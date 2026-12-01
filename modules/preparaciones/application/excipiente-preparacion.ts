/**
 * Excipiente lifecycle (openspec/specs/excipiente-preparacion/spec.md): stored on the preparación (no línea de pesaje)
 * with line-less stock reservas/egresos (never contralor, never libro detalle; appears in `formula_texto`).
 * Callers lock candidate partidas (`partidasCandidatasExcipienteEnTx`) in the same id-ordered statement as the líneas
 * to avoid deadlocks against `confirmarReservasReceta`.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { Decimal, dec } from "@/shared/decimal";
import { DomainError } from "@/shared/errors";
import { formatNumero } from "@/shared/format/cantidad";
import { estaVencida } from "@/modules/stock/domain/reparto";
import { cantidadExcipienteAPesar, pesoDeDrogas, textoFormulaExcipiente, unidadesDelItem, type UnidadesDelItem } from "../domain/excipiente-por-unidad";
import { repartirLinea } from "../domain/reparto-linea";
import {
  getLineasParaPreparacion,
  getPartidasFrescas,
  insertEgresoPreparacion,
  listPartidasElegiblesDroga,
  lockPartidasParaConfirmacion,
} from "../infrastructure/confirmacion-repository";
import {
  getDrogaExcipiente,
  getExcipienteDePreparacion,
  getFormaDeItemDeFicha,
  listInsumosDePreparacion,
  setExcipienteEstructurado,
} from "../infrastructure/insumos-repository";
import { deleteReservasSinLinea, insertReservasSinLinea, listReservasSinLinea } from "../infrastructure/reserva-repository";

export interface ExcipienteAReservar {
  drogaId: string;
  cantidad: Decimal;
  porUnidad: boolean;
}

export type ResumenExcipiente = {
  droga: string;
  cantidad: string;
  porUnidad?: { cantidad: string; unidades: string };
  cargado?: string;
  drogasRestadas?: string;
  partidas: { partidaId: string; cantidad: string }[];
};

async function drogaExcipienteValida(tx: Prisma.TransactionClient, tenantId: string, drogaId: string) {
  const droga = await getDrogaExcipiente(tx, tenantId, drogaId);
  if (!droga || !droga.esExcipiente) throw new DomainError("El excipiente elegido no es un excipiente del catálogo: recargá la página.", { fields: ["excipienteDrogaId"] });
  if (!droga.vigente) throw new DomainError(`El excipiente ${droga.nombre} está dado de baja: elegí otro.`, { fields: ["excipienteDrogaId"] });
  return droga;
}

export interface PlanSinLineaInput {
  preparacionId: string;
  droga: { nombre: string; unidadSimbolo: string };
  cantidad: Decimal;
  partidaIds: readonly string[];
  jornada: string;
  mensajeFaltante: string;
  etiqueta?: string;
  fields?: string[];
}

export async function planificarSinLinea(tx: Prisma.TransactionClient, tenantId: string, input: PlanSinLineaInput): Promise<{ partidaId: string; cantidad: Decimal }[]> {
  await lockPartidasParaConfirmacion(tx, tenantId, input.partidaIds);
  const frescas = await getPartidasFrescas(tx, tenantId, input.partidaIds, input.preparacionId);
  const usables = frescas.filter((p) => !estaVencida(p.fechaVencimiento, input.jornada));
  const resultado = repartirLinea(usables, input.cantidad, input.jornada, true);
  if (!resultado.ok) {
    throw new DomainError(
      `Stock insuficiente ${input.etiqueta ?? "del excipiente"} ${input.droga.nombre}: faltan ${formatNumero(resultado.faltante.toString())} ${input.droga.unidadSimbolo}. ${input.mensajeFaltante}`,
      input.fields ? { fields: input.fields } : undefined,
    );
  }
  return resultado.partes.map((p) => ({ partidaId: p.partidaId, cantidad: p.cantidad }));
}

function planificar(tx: Prisma.TransactionClient, tenantId: string, input: PlanSinLineaInput) {
  return planificarSinLinea(tx, tenantId, { fields: ["excipienteCantidad"], ...input });
}

export async function unidadesParaExcipiente(tx: Prisma.TransactionClient, tenantId: string, fichaTecnicaId: string): Promise<UnidadesDelItem> {
  const item = await getFormaDeItemDeFicha(tx, tenantId, fichaTecnicaId);
  const unidades = item ? unidadesDelItem(item) : null;
  if (!unidades) {
    throw new DomainError("Esta forma farmacéutica no se cuenta por unidades: cargá el excipiente como c.s.p. (el peso total).", { fields: ["excipienteCantidad"] });
  }
  return unidades;
}

export async function reservarExcipienteEnTx(
  tx: Prisma.TransactionClient,
  session: AuthenticatedSession,
  input: { preparacionId: string; fichaTecnicaId: string; excipiente: ExcipienteAReservar | null; jornada: string },
): Promise<ResumenExcipiente | null> {
  if (!input.excipiente) return null;
  const { tenantId } = session;
  const droga = await drogaExcipienteValida(tx, tenantId, input.excipiente.drogaId);
  // A droga cannot be both the excipiente and an insumo (line-less rows are distinguished by droga).
  if ((await listInsumosDePreparacion(tx, tenantId, input.preparacionId)).some((i) => i.drogaId === droga.id)) {
    throw new DomainError(`${droga.nombre} ya está cargado como material o insumo: no puede ser también el excipiente.`, { fields: ["excipienteDrogaId"] });
  }
  if (!input.excipiente.cantidad.greaterThan(0)) throw new DomainError("La cantidad del excipiente debe ser mayor que 0.", { fields: ["excipienteCantidad"] });
  const unidades = input.excipiente.porUnidad ? await unidadesParaExcipiente(tx, tenantId, input.fichaTecnicaId) : null;
  const aPesar = cantidadExcipienteAPesar({
    cantidad: input.excipiente.cantidad,
    unidades,
    pesoDrogas: pesoDeDrogas(await getLineasParaPreparacion(tx, tenantId, input.fichaTecnicaId)),
    unidad: droga.unidad,
  });
  if (!aPesar.total.greaterThan(0)) {
    const typed = `${formatNumero(input.excipiente.cantidad.toString())} ${droga.unidadSimbolo}${unidades ? ` por ${unidades.singular}` : ""}`;
    throw new DomainError(`El peso cargado (${typed}) no alcanza para las drogas (${formatNumero(aPesar.drogas!.toString())} ${droga.unidadSimbolo}).`, { fields: ["excipienteCantidad"] });
  }
  const total = aPesar.total;

  // Set excipiente on preparación first: the reserva_stock trigger validates against it.
  await setExcipienteEstructurado(tx, tenantId, input.preparacionId, {
    drogaId: droga.id,
    cantidad: total.toString(),
    cantidadPorUnidad: aPesar.porUnidad ? aPesar.porUnidad.toString() : null,
    texto: textoFormulaExcipiente(droga.nombre, droga.unidadSimbolo, aPesar.porDosis),
  });
  const candidatas = await listPartidasElegiblesDroga(tx, tenantId, droga.id, input.preparacionId);
  const partes = await planificar(tx, tenantId, {
    preparacionId: input.preparacionId,
    droga,
    cantidad: total,
    partidaIds: candidatas.map((p) => p.id),
    jornada: input.jornada,
    mensajeFaltante: "Ingresá stock del excipiente o elegí otro.",
  });
  const filas = partes.map((p) => ({ partidaId: p.partidaId, cantidad: p.cantidad.toString() }));
  await insertReservasSinLinea(tx, { tenantId, preparacionId: input.preparacionId, reservadaPorId: session.usuario.id, partes: filas });
  return {
    droga: droga.nombre,
    cantidad: `${total.toString()} ${droga.unidadSimbolo}`,
    ...(unidades && aPesar.porUnidad ? { porUnidad: { cantidad: `${aPesar.porUnidad.toString()} ${droga.unidadSimbolo}`, unidades: unidades.cantidad.toString() } } : {}),
    ...(aPesar.drogas
      ? { cargado: `${input.excipiente.cantidad.toString()} ${droga.unidadSimbolo}${unidades ? ` por ${unidades.singular}` : ""}`, drogasRestadas: `${aPesar.drogas.toString()} ${droga.unidadSimbolo}` }
      : {}),
    partidas: filas,
  };
}

/** Re-plans without writing so a failed re-plan leaves existing reservas intact. */
export async function replanificarExcipienteEnTx(
  tx: Prisma.TransactionClient,
  session: AuthenticatedSession,
  input: { preparacionId: string; jornada: string },
): Promise<ResumenExcipiente | null> {
  const { tenantId } = session;
  const excipiente = await getExcipienteDePreparacion(tx, tenantId, input.preparacionId);
  if (!excipiente) return null;
  const candidatas = await listPartidasElegiblesDroga(tx, tenantId, excipiente.drogaId, input.preparacionId);
  const partes = await planificar(tx, tenantId, {
    preparacionId: input.preparacionId,
    droga: { nombre: excipiente.drogaNombre, unidadSimbolo: excipiente.unidadSimbolo },
    cantidad: dec(excipiente.cantidad),
    partidaIds: candidatas.map((p) => p.id),
    jornada: input.jornada,
    mensajeFaltante: "Liberá la reserva y elegí otro excipiente, o ingresá stock.",
  });
  return { droga: excipiente.drogaNombre, cantidad: `${excipiente.cantidad} ${excipiente.unidadSimbolo}`, partidas: partes.map((p) => ({ partidaId: p.partidaId, cantidad: p.cantidad.toString() })) };
}

export async function guardarReservaExcipienteEnTx(
  tx: Prisma.TransactionClient,
  session: AuthenticatedSession,
  preparacionId: string,
  resumen: ResumenExcipiente | null,
): Promise<void> {
  if (!resumen) return;
  const excipiente = await getExcipienteDePreparacion(tx, session.tenantId, preparacionId);
  if (excipiente) await deleteReservasSinLinea(tx, session.tenantId, preparacionId, excipiente.drogaId);
  await insertReservasSinLinea(tx, { tenantId: session.tenantId, preparacionId, reservadaPorId: session.usuario.id, partes: resumen.partidas });
}

export async function partidasCandidatasExcipienteEnTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  input: { preparacionId: string; drogaId?: string },
): Promise<string[]> {
  const drogaId = input.drogaId ?? (await getExcipienteDePreparacion(tx, tenantId, input.preparacionId))?.drogaId;
  if (!drogaId) return [];
  return (await listPartidasElegiblesDroga(tx, tenantId, drogaId, input.preparacionId)).map((p) => p.id);
}

export async function partidasReservadasSinLineaEnTx(tx: Prisma.TransactionClient, tenantId: string, preparacionId: string): Promise<string[]> {
  return (await listReservasSinLinea(tx, tenantId, preparacionId)).map((r) => r.partidaId);
}

export async function consumirExcipienteEnTx(
  tx: Prisma.TransactionClient,
  session: AuthenticatedSession,
  input: { preparacionId: string; jornada: string },
): Promise<void> {
  const { tenantId } = session;
  const excipiente = await getExcipienteDePreparacion(tx, tenantId, input.preparacionId);
  if (!excipiente) return;
  const reservadas = await listReservasSinLinea(tx, tenantId, input.preparacionId, excipiente.drogaId);
  if (reservadas.length === 0) {
    throw new DomainError(`No hay stock reservado del excipiente ${excipiente.drogaNombre}: recalculá la reserva.`);
  }
  const partes = await planificar(tx, tenantId, {
    preparacionId: input.preparacionId,
    droga: { nombre: excipiente.drogaNombre, unidadSimbolo: excipiente.unidadSimbolo },
    cantidad: dec(excipiente.cantidad),
    partidaIds: reservadas.map((r) => r.partidaId),
    jornada: input.jornada,
    mensajeFaltante: "Recalculá la reserva.",
  });
  for (const parte of partes) {
    await insertEgresoPreparacion(tx, {
      tenantId,
      partidaId: parte.partidaId,
      cantidad: parte.cantidad.toString(),
      preparacionId: input.preparacionId,
      lineaPesajeId: null,
      registradoPorId: session.usuario.id,
      desvioPropuesta: false,
      potenciaAplicada: null,
    });
  }
}
