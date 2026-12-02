/**
 * Confirms a supplier price list import (openspec/specs/costos-proveedor/spec.md R13, R19-R23).
 * Client preview is never trusted: rows are re-validated via `registrarFilasEnTx`; `lista_precio_proveedor` is
 * append-only and FK-referenced by costos, so its header is inserted only after all rows pass and before costos are written.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { record as auditRecord } from "@/shared/audit";
import { DomainError, ValidationError } from "@/shared/errors";
import { formatFecha } from "@/shared/format/fecha";
import { uuid } from "@/shared/validation";
import { normalizarTextoDroga } from "@/modules/recetas/domain/importacion-receta";
import { limpiarSinonimo, SINONIMO_MAX_LARGO } from "@/modules/drogas/domain/sinonimo";
import { mensajeFechaListaInvalida, mensajeListaYaImportada } from "../domain/importacion-lista";
import {
  buscarListaPorHash,
  getDrogaAlias,
  insertDrogaAlias,
  insertListaPrecioProveedor,
} from "../infrastructure/lista-repository";
import {
  getContextoTemporal,
  getDrogasParaCosto,
} from "../infrastructure/referencias-repository";
import { MAX_FILAS_COSTOS, registrarFilasEnTx } from "./registrar-costos-proveedor";

const CONTEXTO_AUDITORIA = { origen: "importacion_lista_precios" } as const;

/** Shape of costo fields is validated inside `registrarFilasEnTx` so errors point at `filas.<i>.<campo>`. */
const filaImportacionWire = z.object({
  drogaId: z.unknown().optional(),
  precioInformado: z.unknown().optional(),
  unidadPrecioId: z.unknown().optional(),
  descripcionProveedor: z.unknown().optional(),
  vigenteEsperadoId: z.unknown().optional(),
  recordarEquivalencia: z.boolean().optional(),
  alicuotaIva: z.unknown().optional(),
  numeroFila: z.number().int().positive().optional(),
});

const importarListaPreciosInput = z.object({
  proveedorId: uuid,
  fechaLista: z.string().trim(),
  nombreArchivo: z.string().trim().min(1, "Falta el nombre del archivo.").max(255),
  hashSha256: z.string().regex(/^[0-9a-f]{64}$/, "El hash del archivo no es válido: volvé a leerlo."),
  formato: z.enum(["XLS", "XLSX"]),
  filasLeidas: z.number().int().min(0).max(100_000),
  filas: z.array(filaImportacionWire).min(1, "No hay costos para actualizar.").max(MAX_FILAS_COSTOS, `No se pueden cargar más de ${MAX_FILAS_COSTOS} costos juntos.`),
});

export type ImportarListaPreciosWireInput = z.input<typeof importarListaPreciosInput>;

export interface ResultadoImportacionLista {
  listaPrecioId: string;
  insertados: number;
  reemplazados: number;
  sinCambios: number;
  equivalencias: number;
}

/** Prisma P2002 (`mapDbError` would turn a racing duplicate import into a generic error). */
function esViolacionDeUnicidad(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

export const importarListaPreciosCommand = defineCommand({
  name: "costos-proveedor.importar-lista",
  permiso: "costos.proveedor.gestionar",
  input: importarListaPreciosInput,
  audit: {
    skip: true,
    reason:
      "Writes one audit record per created costo (via registrarFilasEnTx), one for the lista header and one per droga synonym itself, via audit.record in the same transaction -- see the module doc comment.",
  },
  handler: async ({ tx, session, input }) => {
    const { tenantId } = session;
    const { jornadaActual, zonaHoraria } = await getContextoTemporal(tx, tenantId);

    const mensajeFecha = mensajeFechaListaInvalida(input.fechaLista, jornadaActual);
    if (mensajeFecha) throw new ValidationError(mensajeFecha, { fields: ["fechaLista"] });
    if (input.filas.length > input.filasLeidas) {
      throw new ValidationError("Se quieren aplicar más filas que las leídas del archivo. Volvé a leer la lista.");
    }

    // R23: optimistic check requires every row to carry `vigenteEsperadoId` (`null` = none); never skipped by omission.
    const sinEsperado = input.filas.findIndex((fila) => fila.vigenteEsperadoId === undefined);
    if (sinEsperado !== -1) {
      throw new ValidationError("Falta el dato del costo vigente de una fila: volvé a leer la lista.", { fields: [`filas.${sinEsperado}.vigenteEsperadoId`] });
    }

    // R21 early check with import date; DB unique index is the final guard against concurrent imports.
    const yaImportada = await buscarListaPorHash(tx, tenantId, input.proveedorId, input.hashSha256);
    if (yaImportada) throw new DomainError(mensajeListaYaImportada(formatFecha(yaImportada.registradoEn, zonaHoraria)));

    let listaPrecioId = "";
    const resultado = await registrarFilasEnTx(tx, session, {
      proveedorId: input.proveedorId,
      filas: input.filas.map((fila) => ({ ...fila, fechaPrecio: input.fechaLista })),
      listaPrecioId: null,
      mensajeConflicto: (drogaNombre) => `El costo de ${drogaNombre} cambió mientras revisabas la lista. Volvé a leer el archivo.`,
      etiquetaFila: (indice) => String(input.filas[indice]?.numeroFila ?? indice + 1),
      contexto: CONTEXTO_AUDITORIA,
      crearListaPrecio: async ({ filasAplicadas, proveedor }) => {
        let lista: { id: string };
        try {
          lista = await insertListaPrecioProveedor(tx, {
            tenantId,
            proveedorId: input.proveedorId,
            formato: input.formato,
            nombreArchivo: input.nombreArchivo,
            hashSha256: input.hashSha256,
            fechaLista: input.fechaLista,
            filasLeidas: input.filasLeidas,
            filasAplicadas,
            registradoPorId: session.usuario.id,
          });
        } catch (error) {
          if (esViolacionDeUnicidad(error)) throw new DomainError("Esta lista ya fue importada para este proveedor.");
          throw error;
        }
        await auditRecord(tx, {
          tenantId,
          usuarioId: session.usuario.id,
          entidad: "lista_precio_proveedor",
          entidadId: lista.id,
          accion: TipoAccion.CREAR,
          contexto: CONTEXTO_AUDITORIA,
          valorNuevo: {
            proveedor: proveedor.razonSocial,
            formato: input.formato,
            nombreArchivo: input.nombreArchivo,
            hashSha256: input.hashSha256,
            fechaLista: input.fechaLista,
            filasLeidas: input.filasLeidas,
            filasAplicadas,
          },
        });
        listaPrecioId = lista.id;
        return lista.id;
      },
    });

    // openspec/specs/sinonimos-droga/spec.md
    const aRecordar = input.filas.flatMap((fila, indice) => {
      const drogaId = uuid.safeParse(fila.drogaId);
      const texto = typeof fila.descripcionProveedor === "string" ? limpiarSinonimo(fila.descripcionProveedor) : "";
      // Texts exceeding the DB synonym length limit are not remembered; the costo row still applies.
      return fila.recordarEquivalencia === true && drogaId.success && texto.length > 0 && texto.length <= SINONIMO_MAX_LARGO ? [{ indice, drogaId: drogaId.data, texto }] : [];
    });
    const nombresDroga = await getDrogasParaCosto(tx, tenantId, aRecordar.map((equivalencia) => equivalencia.drogaId));
    const vistos = new Set<string>();
    let equivalencias = 0;
    for (const equivalencia of aRecordar) {
      const aliasNormalizado = normalizarTextoDroga(equivalencia.texto);
      if (aliasNormalizado.length === 0 || vistos.has(aliasNormalizado)) continue;
      vistos.add(aliasNormalizado);
      const existente = await getDrogaAlias(tx, tenantId, aliasNormalizado);
      if (existente) {
        if (existente.drogaId === equivalencia.drogaId || existente.esNombre) continue;
        throw new DomainError(`«${equivalencia.texto}» ya está asociado a otra droga. Volvé a leer la lista.`, { fields: [`filas.${equivalencia.indice}.drogaId`] });
      }
      const alias = await insertDrogaAlias(tx, { tenantId, drogaId: equivalencia.drogaId, aliasNormalizado, texto: equivalencia.texto, creadoPorId: session.usuario.id });
      await auditRecord(tx, {
        tenantId,
        usuarioId: session.usuario.id,
        entidad: "droga_alias",
        entidadId: alias.id,
        accion: TipoAccion.CREAR,
        contexto: CONTEXTO_AUDITORIA,
        valorNuevo: { sinonimo: equivalencia.texto, aliasNormalizado, drogaId: equivalencia.drogaId, droga: nombresDroga.get(equivalencia.drogaId)?.nombre ?? null },
      });
      equivalencias += 1;
    }

    return {
      output: {
        listaPrecioId,
        insertados: resultado.insertados,
        reemplazados: resultado.reemplazados,
        sinCambios: resultado.sinCambios,
        equivalencias,
      } satisfies ResultadoImportacionLista,
    };
  },
});

export async function importarListaPrecios(input: ImportarListaPreciosWireInput): Promise<ResultadoImportacionLista> {
  return importarListaPreciosCommand.execute(input);
}
