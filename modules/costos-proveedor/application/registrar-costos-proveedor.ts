/**
 * Single write path for `fsj.costo_proveedor` (openspec/specs/costos-proveedor/spec.md R20, R23, R24).
 * Both manual entries and confirmed list imports go through `registrarFilasEnTx` so validation,
 * row locking, versioning and per-row auditing are identical.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { recordMany as auditRecordMany, type AuditRecordInput } from "@/shared/audit";
import { DomainError, NotFoundError, ValidationError } from "@/shared/errors";
import { formatFechaIso } from "@/shared/format/fecha";
import { fieldLabel } from "@/shared/labels/field-labels";
import { uuid } from "@/shared/validation";
import { calcularConIva, detectarDuplicados, filaCostoSchema, planVersionar, validarFilaCosto } from "../domain/costo-proveedor";
import type { PlanVersionado } from "../domain/costo-proveedor";
import {
  ahoraServidor,
  cerrarVigentes,
  insertCostosProveedor,
  lockVigentes,
} from "../infrastructure/costo-proveedor-repository";
import type { CostoProveedorVigenteBloqueado, NuevoCostoProveedorInput } from "../infrastructure/costo-proveedor-repository";
import {
  getAlicuotaIvaPorDefecto,
  getDrogasParaCosto,
  getProveedorParaCosto,
  getUnidadesParaCosto,
  jornadaActualTenant,
} from "../infrastructure/referencias-repository";
import type { DrogaParaCosto, UnidadCosto } from "../infrastructure/referencias-repository";

export const MAX_FILAS_COSTOS = 5000;

const MAX_ERRORES_EN_MENSAJE = 5;

/** Validated inside `registrarFilasEnTx` so date checks use server jornada and errors target `filas.<i>.<campo>`. */
const filaWire = z.object({
  drogaId: z.unknown().optional(),
  precioInformado: z.unknown().optional(),
  unidadPrecioId: z.unknown().optional(),
  fechaPrecio: z.unknown().optional(),
  alicuotaIva: z.unknown().optional(),
  descripcionProveedor: z.unknown().optional(),
  motivo: z.unknown().optional(),
  vigenteEsperadoId: z.unknown().optional(),
});

const registrarCostosProveedorInput = z.object({
  proveedorId: uuid,
  filas: z.array(filaWire).min(1, "Cargá al menos un costo.").max(MAX_FILAS_COSTOS, `No se pueden cargar más de ${MAX_FILAS_COSTOS} costos juntos.`),
});

export type RegistrarCostosProveedorWireInput = z.input<typeof registrarCostosProveedorInput>;

function filaConEsperadoSchema(jornadaActual: string) {
  return filaCostoSchema(jornadaActual).extend({ vigenteEsperadoId: uuid.nullable().optional() });
}

export type FilaCostoValidada = z.output<ReturnType<typeof filaConEsperadoSchema>>;

export type ResultadoFila = "INSERTADO" | "REEMPLAZADO" | "SIN_CAMBIOS";

export interface ResultadoRegistroCostos {
  insertados: number;
  reemplazados: number;
  sinCambios: number;
  ids: string[];
  filas: { indice: number; resultado: ResultadoFila; id: string | null }[];
}

export interface ResumenPlanRegistro {
  filasAplicadas: number;
  sinCambios: number;
  proveedor: { id: string; razonSocial: string };
}

export interface RegistrarFilasArgs {
  proveedorId: string;
  filas: readonly unknown[];
  listaPrecioId: string | null;
  /** Called once after all rows pass and before writing costos: header is append-only (needs final `filasAplicadas`) and FK-referenced by costos. */
  crearListaPrecio?: (resumen: ResumenPlanRegistro) => Promise<string>;
  etiquetaFila?: (indice: number) => string;
  mensajeConflicto?: (drogaNombre: string) => string;
  contexto?: Prisma.InputJsonValue;
}

interface ErrorFila {
  indice: number;
  campo: string;
  mensaje: string;
}

function lanzarSiHayErrores(errores: readonly ErrorFila[], totalFilas: number, etiquetaFila: (indice: number) => string): void {
  if (errores.length === 0) return;
  const ordenados = [...errores].sort((a, b) => a.indice - b.indice);
  const texto = ordenados.slice(0, MAX_ERRORES_EN_MENSAJE).map((e) => (totalFilas > 1 ? `Fila ${etiquetaFila(e.indice)}: ${e.mensaje}` : e.mensaje));
  const resto = ordenados.length - texto.length;
  throw new ValidationError(resto > 0 ? `${texto.join(" ")} (y ${resto} errores más)` : texto.join(" "), {
    fields: [...new Set(ordenados.map((e) => `filas.${e.indice}.${e.campo}`))],
  });
}

function mensajeConflictoManual(drogaNombre: string): string {
  return `El costo de ${drogaNombre} cambió mientras lo editabas. Volvé a cargar la página.`;
}

interface AccionPlanificada {
  indice: number;
  fila: FilaCostoValidada;
  droga: DrogaParaCosto;
  costoUnitario: string;
  alicuotaIva: string;
  precioInformadoConIva: string;
  costoUnitarioConIva: string;
  plan: PlanVersionado;
  vigente: CostoProveedorVigenteBloqueado | undefined;
}

function resumenCosto(
  precio: { precioInformado: string; costoUnitario: string; alicuotaIva: string; precioInformadoConIva: string; fechaPrecio: string },
  unidad: Pick<UnidadCosto, "simbolo"> | undefined,
): Prisma.InputJsonObject {
  return {
    precioInformado: precio.precioInformado,
    unidadPrecio: unidad?.simbolo ?? null,
    costoUnitario: precio.costoUnitario,
    alicuotaIva: precio.alicuotaIva,
    precioInformadoConIva: precio.precioInformadoConIva,
    fechaPrecio: precio.fechaPrecio,
  };
}

export async function registrarFilasEnTx(tx: Prisma.TransactionClient, session: AuthenticatedSession, args: RegistrarFilasArgs): Promise<ResultadoRegistroCostos> {
  const { tenantId } = session;
  const { proveedorId } = args;
  let listaPrecioId = args.listaPrecioId;
  const total = args.filas.length;
  const mensajeConflicto = args.mensajeConflicto ?? mensajeConflictoManual;
  const etiquetaFila = args.etiquetaFila ?? ((indice: number) => String(indice + 1));
  const esImportacion = listaPrecioId !== null || args.crearListaPrecio !== undefined;
  const contexto = args.contexto ?? { origen: esImportacion ? "importacion_lista_precios" : "carga_manual_costo_proveedor" };

  const jornadaActual = await jornadaActualTenant(tx, tenantId);
  const esquema = filaConEsperadoSchema(jornadaActual);
  const erroresForma: ErrorFila[] = [];
  const filas: FilaCostoValidada[] = [];
  args.filas.forEach((cruda, indice) => {
    const resultado = esquema.safeParse(cruda);
    if (resultado.success) {
      filas.push(resultado.data);
      return;
    }
    for (const issue of resultado.error.issues) {
      const campo = issue.path.length > 0 ? String(issue.path[0]) : "drogaId";
      erroresForma.push({ indice, campo, mensaje: `${fieldLabel(campo)}: ${issue.message}` });
    }
  });
  lanzarSiHayErrores(erroresForma, total, etiquetaFila);

  const proveedor = await getProveedorParaCosto(tx, tenantId, proveedorId);
  if (!proveedor) throw new NotFoundError("Proveedor no encontrado.");
  if (proveedor.fechaBaja !== null) throw new DomainError("El proveedor está dado de baja: no se le pueden cargar costos.", { fields: ["proveedorId"] });

  const errores: ErrorFila[] = [];
  for (const indice of detectarDuplicados(filas)) {
    errores.push({ indice, campo: "drogaId", mensaje: "La droga está repetida en la carga: dejá una sola fila por droga." });
  }

  const drogas = await getDrogasParaCosto(tx, tenantId, filas.map((fila) => fila.drogaId));
  const unidades = await getUnidadesParaCosto(tx, [...filas.map((fila) => fila.unidadPrecioId), ...[...drogas.values()].map((droga) => droga.unidadBaseId)]);
  const costosUnitarios = new Map<number, string>();
  filas.forEach((fila, indice) => {
    const droga = drogas.get(fila.drogaId);
    if (!droga) {
      errores.push({ indice, campo: "drogaId", mensaje: "La droga no existe." });
      return;
    }
    if (droga.fechaBaja !== null) {
      errores.push({ indice, campo: "drogaId", mensaje: `La droga ${droga.nombre} está dada de baja: no se le pueden cargar costos.` });
      return;
    }
    const unidadPrecio = unidades.get(fila.unidadPrecioId);
    const unidadBase = unidades.get(droga.unidadBaseId);
    if (!unidadPrecio || !unidadBase) {
      errores.push({ indice, campo: "unidadPrecioId", mensaje: "La unidad del precio elegida no existe." });
      return;
    }
    const validacion = validarFilaCosto({ precioInformado: fila.precioInformado, unidadPrecio, unidadBase });
    if (!validacion.ok) {
      errores.push({ indice, campo: validacion.problema === "COSTO_NULO" ? "precioInformado" : "unidadPrecioId", mensaje: validacion.mensaje });
      return;
    }
    costosUnitarios.set(indice, validacion.costoUnitario);
  });
  lanzarSiHayErrores(errores, total, etiquetaFila);

  // Lock every pair's vigente before deciding versioning or optimistic checks (R23).
  const bloqueados = await lockVigentes(
    tx,
    tenantId,
    filas.map((fila) => ({ drogaId: fila.drogaId, proveedorId })),
  );
  const vigentePorDroga = new Map(bloqueados.map((vigente) => [vigente.drogaId, vigente]));

  const necesitaAlicuotaPorDefecto = filas.some((fila) => fila.alicuotaIva === null && !vigentePorDroga.get(fila.drogaId)?.alicuotaIva);
  const alicuotaPorDefecto = necesitaAlicuotaPorDefecto ? await getAlicuotaIvaPorDefecto(tx, tenantId) : null;
  const planificadas: AccionPlanificada[] = [];
  const erroresPlan: ErrorFila[] = [];
  filas.forEach((fila, indice) => {
    const droga = drogas.get(fila.drogaId)!;
    const vigente = vigentePorDroga.get(fila.drogaId);
    if (fila.vigenteEsperadoId !== undefined && (vigente?.id ?? null) !== fila.vigenteEsperadoId) {
      throw new DomainError(mensajeConflicto(droga.nombre), { fields: [`filas.${indice}.drogaId`] });
    }
    const alicuotaIva = fila.alicuotaIva ?? vigente?.alicuotaIva ?? alicuotaPorDefecto!;
    const plan = planVersionar({
      vigente: vigente
        ? { id: vigente.id, precioInformado: vigente.precioInformado, unidadPrecioId: vigente.unidadPrecioId, fechaPrecio: vigente.fechaPrecio, alicuotaIva: vigente.alicuotaIva }
        : null,
      nuevo: { precioInformado: fila.precioInformado, unidadPrecioId: fila.unidadPrecioId, fechaPrecio: fila.fechaPrecio, alicuotaIva },
    });
    if (plan.tipo === "RECHAZAR") {
      erroresPlan.push({
        indice,
        campo: "fechaPrecio",
        mensaje: `Ya hay un precio de ${droga.nombre} de este proveedor con fecha ${formatFechaIso(vigente!.fechaPrecio)}, más nuevo que el ingresado: un precio más antiguo no lo reemplaza.`,
      });
      return;
    }
    const costoUnitario = costosUnitarios.get(indice)!;
    const conIva = calcularConIva({ precioInformado: fila.precioInformado, costoUnitario, alicuotaIva });
    planificadas.push({ indice, fila, droga, costoUnitario, alicuotaIva, ...conIva, plan, vigente });
  });
  lanzarSiHayErrores(erroresPlan, total, etiquetaFila);

  const aEscribir = planificadas.filter((accion) => accion.plan.tipo !== "SIN_CAMBIOS");
  if (args.crearListaPrecio) {
    listaPrecioId = await args.crearListaPrecio({
      filasAplicadas: aEscribir.length,
      sinCambios: planificadas.length - aEscribir.length,
      proveedor: { id: proveedor.id, razonSocial: proveedor.razonSocial },
    });
  }

  const unidadesFaltantes = aEscribir.flatMap((accion) => (accion.vigente && !unidades.has(accion.vigente.unidadPrecioId) ? [accion.vigente.unidadPrecioId] : []));
  const unidadesVigentes = unidadesFaltantes.length > 0 ? new Map([...unidades, ...(await getUnidadesParaCosto(tx, unidadesFaltantes))]) : unidades;
  const ahora = aEscribir.length > 0 ? await ahoraServidor(tx) : null;

  const resultado: ResultadoRegistroCostos = { insertados: 0, reemplazados: 0, sinCambios: 0, ids: [], filas: [] };
  const aCerrar: string[] = [];
  const nuevos: NuevoCostoProveedorInput[] = [];
  const auditorias: AuditRecordInput[] = [];
  for (const accion of planificadas) {
    const { indice, fila, droga, costoUnitario, alicuotaIva, precioInformadoConIva, costoUnitarioConIva, plan, vigente } = accion;
    if (plan.tipo === "SIN_CAMBIOS" || ahora === null) {
      resultado.sinCambios += 1;
      resultado.filas.push({ indice, resultado: "SIN_CAMBIOS", id: null });
      continue;
    }
    if (plan.tipo === "REEMPLAZAR") aCerrar.push(plan.cerrarId);

    const creado = { id: randomUUID() };
    nuevos.push({
      id: creado.id,
      tenantId,
      drogaId: fila.drogaId,
      proveedorId,
      precioInformado: fila.precioInformado,
      unidadPrecioId: fila.unidadPrecioId,
      costoUnitario,
      alicuotaIva,
      precioInformadoConIva,
      costoUnitarioConIva,
      fechaPrecio: fila.fechaPrecio,
      descripcionProveedor: fila.descripcionProveedor,
      listaPrecioId,
      motivo: fila.motivo,
      vigenteDesde: ahora,
      creadoPorId: session.usuario.id,
    });

    auditorias.push({
      tenantId,
      usuarioId: session.usuario.id,
      entidad: "costo_proveedor",
      entidadId: creado.id,
      accion: TipoAccion.CREAR,
      contexto,
      ...(plan.tipo === "REEMPLAZAR" && vigente
        ? { valorAnterior: resumenCosto(vigente, unidadesVigentes.get(vigente.unidadPrecioId)) }
        : {}),
      valorNuevo: {
        droga: droga.nombre,
        proveedor: proveedor.razonSocial,
        ...resumenCosto({ precioInformado: fila.precioInformado, costoUnitario, alicuotaIva, precioInformadoConIva, fechaPrecio: fila.fechaPrecio }, unidadesVigentes.get(fila.unidadPrecioId)),
        ...(fila.descripcionProveedor ? { descripcionProveedor: fila.descripcionProveedor } : {}),
        ...(fila.motivo ? { motivo: fila.motivo } : {}),
        ...(listaPrecioId ? { listaPrecioId } : {}),
      },
    });

    resultado.ids.push(creado.id);
    if (plan.tipo === "REEMPLAZAR") resultado.reemplazados += 1;
    else resultado.insertados += 1;
    resultado.filas.push({ indice, resultado: plan.tipo === "REEMPLAZAR" ? "REEMPLAZADO" : "INSERTADO", id: creado.id });
  }
  // Closes first: the partial unique index allows one vigente per pair (R1).
  if (ahora !== null) await cerrarVigentes(tx, tenantId, aCerrar, ahora);
  await insertCostosProveedor(tx, nuevos);
  await auditRecordMany(tx, auditorias);
  return resultado;
}

export const registrarCostosProveedorCommand = defineCommand({
  name: "costos-proveedor.registrar",
  permiso: "costos.proveedor.gestionar",
  input: registrarCostosProveedorInput,
  audit: {
    skip: true,
    reason: "Writes one audit record per created costo (entidad costo_proveedor, CREAR, with the closed version as valorAnterior) itself, via audit.record in the same transaction -- see the module doc comment.",
  },
  handler: async ({ tx, session, input }) => {
    const output = await registrarFilasEnTx(tx, session, { proveedorId: input.proveedorId, filas: input.filas, listaPrecioId: null });
    return { output };
  },
});

export async function registrarCostosProveedor(input: RegistrarCostosProveedorWireInput): Promise<ResultadoRegistroCostos> {
  return registrarCostosProveedorCommand.execute(input);
}
