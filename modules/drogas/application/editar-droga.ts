/**
 * Updates a droga, its synonyms (openspec/specs/sinonimos-droga/spec.md), and its contralor APERTURA if newly
 * controlled (openspec/specs/existencia-inicial/spec.md R12). Locks the row before reading so `tieneAlgunaPartida`
 * is not stale under concurrency (also enforced by DB trigger `trg_droga_validar_clasificacion_inmutable`);
 * `esControlada`/`tipoControl`/`unidadBaseId` are immutable once partidas exist to preserve contralor continuity.
 */
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { record as auditRecord } from "@/shared/audit";
import { ConflictError, DomainError, NotFoundError, ValidationError } from "@/shared/errors";
import { nonEmptyString, uuid } from "@/shared/validation";
import {
  CLASES_DROGA,
  MENSAJE_INSUMO_CONTROLADO,
  MENSAJE_UI_PARTIDAS_EN_STOCK,
  MENSAJE_CONCENTRACION_PARTIDAS_EN_STOCK,
  MENSAJE_UI_REQUIERE_MASA,
  MENSAJE_UI_SOLO_DROGA,
  TIPOS_CONTROL,
  claseValida,
  seDosificaEnUiValida,
  tipoControlValido,
  puedeCambiarClasificacion,
  nonNegativeDecimalString,
  type ClaseDroga,
  type TipoControl,
} from "../domain/droga";
import { normalizarTexto } from "../domain/normalizar";
import { SINONIMO_MAX_LARGO, limpiarSinonimo, mensajeConflictoNombre } from "../domain/sinonimo";
import {
  existeNombreVigente,
  getDrogaParaAccion,
  getEtiquetasUnidades,
  lockDrogaParaAccion,
  tieneAlgunaPartida,
  tienePartidaUiConStock,
  tienePartidaConcentradaConStock,
  updateDrogaDatos,
} from "../infrastructure/droga-repository";
import { insertSinonimo, listSinonimosDeDroga, quitarSinonimo } from "../infrastructure/sinonimo-repository";
import { registrarAperturaContralorEnTx, requiereAperturaContralorEnTx } from "@/modules/libro/application/registrar-apertura-contralor";
import { aplicarFormulaEnTx, formulaInput, type FormulaInputCrudo } from "./guardar-formula";

const editarDrogaInput = z.object({
  id: uuid,
  nombre: nonEmptyString,
  unidadBaseId: uuid.optional(),
  esControlada: z.boolean().optional(),
  tipoControl: z.enum(TIPOS_CONTROL).optional(),
  clase: z.enum(CLASES_DROGA).optional(),
  stockMinimo: nonNegativeDecimalString,
  sugerirDilucion: z.boolean().optional(),
  seDosificaEnUi: z.boolean().optional(),
  admiteConcentracion: z.boolean().optional(),
  sinonimos: z.array(z.string().max(SINONIMO_MAX_LARGO, `Como máximo ${SINONIMO_MAX_LARGO} caracteres.`)).max(50).optional(),
  sinonimosCargados: z.array(uuid).max(50).default([]),
  /** Required only when the edit makes the droga controlled with the contralor activo (R12). */
  saldoAperturaContralor: nonNegativeDecimalString.optional(),
  /** openspec/changes/lotes-elaborados EL3: `null` removes it; omitted = untouched. */
  formula: formulaInput.optional(),
  version: z.object({
    nombre: z.string(),
    unidadBaseId: z.string(),
    esControlada: z.boolean(),
    tipoControl: z.enum(TIPOS_CONTROL),
    clase: z.enum(CLASES_DROGA),
    stockMinimo: z.string(),
  }),
});

export interface EditarDrogaInput {
  id: string;
  nombre: string;
  unidadBaseId?: string;
  esControlada?: boolean;
  tipoControl?: string;
  clase?: string;
  stockMinimo: string;
  sugerirDilucion?: boolean;
  seDosificaEnUi?: boolean;
  admiteConcentracion?: boolean;
  sinonimos?: string[];
  sinonimosCargados?: string[];
  saldoAperturaContralor?: string;
  formula?: FormulaInputCrudo | null;
  version: { nombre: string; unidadBaseId: string; esControlada: boolean; tipoControl: string; clase: string; stockMinimo: string };
}

export const CONCURRENCY_MESSAGE = "La droga fue modificada por otra persona, recargá.";

export const editarDrogaCommand = defineCommand({
  name: "drogas.editar",
  permiso: "drogas.editar",
  input: editarDrogaInput,
  audit: { entidad: "droga", accion: "MODIFICAR" },
  handler: async ({ tx, session, input }) => {
    const locked = await lockDrogaParaAccion(tx, session.tenantId, input.id);
    if (!locked) throw new NotFoundError("Droga no encontrada.");

    const actual = await getDrogaParaAccion(tx, session.tenantId, input.id);
    if (!actual) throw new NotFoundError("Droga no encontrada.");

    // Concurrent soft-delete after the form loaded is a conflict.
    if (actual.fechaBaja !== null) {
      throw new ConflictError(CONCURRENCY_MESSAGE);
    }

    if (
      actual.nombre !== input.version.nombre ||
      actual.unidadBaseId !== input.version.unidadBaseId ||
      actual.esControlada !== input.version.esControlada ||
      actual.tipoControl !== input.version.tipoControl ||
      actual.clase !== input.version.clase ||
      actual.stockMinimo !== input.version.stockMinimo
    ) {
      throw new ConflictError(CONCURRENCY_MESSAGE);
    }

    const unidadBaseId = input.unidadBaseId ?? actual.unidadBaseId;
    const tipoControl = input.tipoControl ?? (actual.tipoControl as TipoControl);
    const esControlada = input.esControlada ?? tipoControl !== "NINGUNO";

    if (!tipoControlValido(esControlada, tipoControl)) {
      throw new ValidationError('El tipo de control debe ser "Ninguno" si y solo si la droga no es controlada.');
    }
    const clase = input.clase ?? (actual.clase as ClaseDroga);
    if (!claseValida(clase, tipoControl)) throw new ValidationError(MENSAJE_INSUMO_CONTROLADO, { fields: ["clase", "tipoControl"] });

    const seDosificaEnUi = input.seDosificaEnUi ?? actual.seDosificaEnUi;
    if (!seDosificaEnUiValida(seDosificaEnUi, clase)) {
      throw new ValidationError(MENSAJE_UI_SOLO_DROGA, { fields: ["seDosificaEnUi", "clase"] });
    }
    if (seDosificaEnUi) {
      const unidad = await tx.unidadMedida.findUnique({ where: { id: unidadBaseId }, select: { tipoMagnitud: true } });
      if (unidad?.tipoMagnitud !== "MASA") {
        throw new ValidationError(MENSAJE_UI_REQUIERE_MASA, { fields: ["seDosificaEnUi", "unidadBaseId"] });
      }
    }
    if (actual.seDosificaEnUi && !seDosificaEnUi) {
      if (await tienePartidaUiConStock(tx, session.tenantId, input.id)) {
        throw new ValidationError(MENSAJE_UI_PARTIDAS_EN_STOCK, { fields: ["seDosificaEnUi"] });
      }
    }
    const admiteConcentracion = input.admiteConcentracion ?? actual.admiteConcentracion;
    if (actual.admiteConcentracion && !admiteConcentracion && (await tienePartidaConcentradaConStock(tx, session.tenantId, input.id))) {
      throw new ValidationError(MENSAJE_CONCENTRACION_PARTIDAS_EN_STOCK, { fields: ["admiteConcentracion"] });
    }

    const sinonimos = input.sinonimos ? await planificarSinonimos(tx, session.tenantId, input.id, input.nombre, input.sinonimos, input.sinonimosCargados) : null;
    const auditarSinonimo = (entidadId: string, accion: TipoAccion, valores: { valorAnterior?: Prisma.InputJsonValue; valorNuevo: Prisma.InputJsonValue }) =>
      auditRecord(tx, { tenantId: session.tenantId, usuarioId: session.usuario.id, entidad: "droga_alias", entidadId, accion, ...valores });

    const sinonimosQuitados: string[] = [];
    if (sinonimos) {
      const now = new Date();
      for (const quitado of sinonimos.quitar) {
        // Already removed concurrently.
        if (!(await quitarSinonimo(tx, session.tenantId, quitado.id, now))) continue;
        sinonimosQuitados.push(quitado.texto);
        await auditarSinonimo(quitado.id, TipoAccion.BAJA, {
          valorAnterior: { sinonimo: quitado.texto, drogaId: input.id, droga: actual.nombre, fechaBaja: null },
          valorNuevo: { fechaBaja: now.toISOString() },
        });
      }
    }

    // Checked only when nombre changes; runs after removals so a droga can be renamed to one of its own synonyms.
    if (input.nombre !== actual.nombre) {
      const conflicto = await existeNombreVigente(tx, session.tenantId, input.nombre, input.id);
      if (conflicto) throw new ValidationError(mensajeConflictoNombre(conflicto, input.id), { fields: ["nombre"] });
    }

    const cambiaClasificacion =
      unidadBaseId !== actual.unidadBaseId || esControlada !== actual.esControlada || tipoControl !== actual.tipoControl;

    if (cambiaClasificacion) {
      const tienePartidas = await tieneAlgunaPartida(tx, session.tenantId, input.id);
      if (!puedeCambiarClasificacion(tienePartidas)) {
        throw new DomainError(
          "No se puede cambiar la unidad base, si es controlada o el tipo de control de una droga que ya tiene partidas: afectaría la continuidad del libro de contralor.",
        );
      }
    }

    const requiereApertura =
      cambiaClasificacion && tipoControl !== actual.tipoControl && (await requiereAperturaContralorEnTx(tx, session.tenantId, input.id, tipoControl));
    if (requiereApertura && input.saldoAperturaContralor === undefined) {
      throw new ValidationError(
        "El contralor está activo: cargá el saldo de apertura de la droga (el del libro manual, 0 si la farmacia nunca la tuvo).",
        { fields: ["saldoAperturaContralor"] },
      );
    }

    const updated = await updateDrogaDatos(
      tx,
      session.tenantId,
      {
        id: input.id,
        nombre: input.nombre,
        clase,
        stockMinimo: input.stockMinimo.toString(),
        ...(input.sugerirDilucion !== undefined ? { sugerirDilucion: input.sugerirDilucion } : {}),
        ...(input.seDosificaEnUi !== undefined ? { seDosificaEnUi: input.seDosificaEnUi } : {}),
        ...(input.admiteConcentracion !== undefined ? { admiteConcentracion: input.admiteConcentracion } : {}),
        ...(cambiaClasificacion ? { clasificacion: { unidadBaseId, esControlada, tipoControl } } : {}),
      },
      {
        nombre: actual.nombre,
        unidadBaseId: actual.unidadBaseId,
        esControlada: actual.esControlada,
        tipoControl: actual.tipoControl,
        clase: actual.clase,
        stockMinimo: actual.stockMinimo,
      },
    );
    if (!updated) throw new ConflictError(CONCURRENCY_MESSAGE);

    if (requiereApertura && input.saldoAperturaContralor !== undefined && tipoControl !== "NINGUNO") {
      await registrarAperturaContralorEnTx(tx, session, {
        drogaId: input.id,
        drogaNombre: input.nombre,
        tipoControl,
        saldo: input.saldoAperturaContralor.toString(),
        unidadMedidaId: unidadBaseId,
      });
    }

    if (sinonimos) {
      for (const nuevo of sinonimos.agregar) {
        const ocupado = await existeNombreVigente(tx, session.tenantId, nuevo.texto, input.id);
        if (ocupado) throw new ValidationError(mensajeConflictoNombre(ocupado, input.id), { fields: [nuevo.campo] });
        const alias = await insertSinonimo(tx, { tenantId: session.tenantId, drogaId: input.id, texto: nuevo.texto, aliasNormalizado: nuevo.aliasNormalizado, creadoPorId: session.usuario.id });
        await auditarSinonimo(alias.id, TipoAccion.CREAR, {
          valorNuevo: { sinonimo: nuevo.texto, aliasNormalizado: nuevo.aliasNormalizado, drogaId: input.id, droga: input.nombre },
        });
      }
    }

    if (input.formula !== undefined) await aplicarFormulaEnTx(tx, session, input.id, input.formula);

    const unidadBaseNueva = cambiaClasificacion ? unidadBaseId : actual.unidadBaseId;
    // Snapshot unit labels now so later unit renames do not rewrite audit history.
    const unidades = await getEtiquetasUnidades(tx, [actual.unidadBaseId, unidadBaseNueva]);
    const etiquetaUnidad = (id: string) => unidades.get(id) ?? null;

    return {
      output: { id: input.id, sinonimosAgregados: sinonimos?.agregar.map((a) => a.texto) ?? [], sinonimosQuitados },
      audit: {
        entidadId: input.id,
        valorAnterior: {
          nombre: actual.nombre,
          unidadBaseId: actual.unidadBaseId,
          unidadBase: etiquetaUnidad(actual.unidadBaseId),
          esControlada: actual.esControlada,
          tipoControl: actual.tipoControl,
          clase: actual.clase,
          stockMinimo: actual.stockMinimo,
          sugerirDilucion: actual.sugerirDilucion,
          seDosificaEnUi: actual.seDosificaEnUi,
          admiteConcentracion: actual.admiteConcentracion,
          ...(sinonimos ? { sinonimos: sinonimos.antes } : {}),
        },
        valorNuevo: {
          nombre: input.nombre,
          unidadBaseId: unidadBaseNueva,
          unidadBase: etiquetaUnidad(unidadBaseNueva),
          esControlada: cambiaClasificacion ? esControlada : actual.esControlada,
          tipoControl: cambiaClasificacion ? tipoControl : actual.tipoControl,
          clase,
          stockMinimo: input.stockMinimo.toString(),
          sugerirDilucion: input.sugerirDilucion ?? actual.sugerirDilucion,
          seDosificaEnUi,
          admiteConcentracion,
          ...(sinonimos ? { sinonimos: sinonimos.despues } : {}),
        },
      },
    };
  },
});

interface PlanSinonimos {
  quitar: { id: string; texto: string }[];
  agregar: { texto: string; aliasNormalizado: string; campo: string }[];
  /** Vigente synonyms before/after save, for the droga's audit row. */
  antes: string[];
  despues: string[];
}

/** Diffs edited synonym rows against vigente synonyms; synonyms added concurrently by others are preserved. */
async function planificarSinonimos(
  tx: Prisma.TransactionClient,
  tenantId: string,
  drogaId: string,
  nombre: string,
  filas: string[],
  cargados: string[],
): Promise<PlanSinonimos> {
  const vigentes = (await listSinonimosDeDroga(tx, tenantId, drogaId)).map((s) => ({ id: s.id, texto: s.texto, normalizado: normalizarTexto(s.texto) }));
  const nombreNormalizado = normalizarTexto(nombre);
  const conservados = new Set<string>();
  const agregar: PlanSinonimos["agregar"] = [];
  const vistos = new Set<string>();

  for (const [i, fila] of filas.entries()) {
    const texto = limpiarSinonimo(fila);
    const aliasNormalizado = normalizarTexto(texto);
    if (aliasNormalizado.length === 0) continue;
    const campo = `sinonimo-${i}`;
    if (aliasNormalizado === nombreNormalizado) throw new ValidationError(`«${texto}» es el mismo nombre principal de la droga.`, { fields: [campo] });
    if (vistos.has(aliasNormalizado)) throw new ValidationError(`«${texto}» está repetido.`, { fields: [campo] });
    vistos.add(aliasNormalizado);

    const mismo = vigentes.find((v) => v.normalizado === aliasNormalizado);
    if (mismo) conservados.add(mismo.id);
    else agregar.push({ texto, aliasNormalizado, campo });
  }

  const loaded = new Set(cargados);
  const quitar = vigentes.filter((v) => loaded.has(v.id) && !conservados.has(v.id)).map(({ id, texto }) => ({ id, texto }));
  const quitados = new Set(quitar.map((q) => q.id));
  const ordenar = (textos: string[]) => [...textos].sort((a, b) => a.localeCompare(b, "es"));
  return {
    quitar,
    agregar,
    antes: ordenar(vigentes.map((v) => v.texto)),
    despues: ordenar([...vigentes.filter((v) => !quitados.has(v.id)).map((v) => v.texto), ...agregar.map((a) => a.texto)]),
  };
}

export async function editarDroga(input: EditarDrogaInput): Promise<{ id: string; sinonimosAgregados: string[]; sinonimosQuitados: string[] }> {
  return editarDrogaCommand.execute(input);
}
