/**
 * openspec/specs/reanalisis-partida/spec.md.
 * Uses `fecha_vencimiento_vigente` (latest reanálisis, else original).
 */
import { z } from "zod";
import { fechaVencimientoLote } from "@/shared/validation";

export type EstadoVencimientoPartida = "NO_VENCE" | "VIGENTE" | "POR_VENCER" | "VENCIDA";

export function sumarDias(iso: string, dias: number): string {
  const fecha = new Date(`${iso}T00:00:00Z`);
  fecha.setUTCDate(fecha.getUTCDate() + dias);
  return fecha.toISOString().slice(0, 10);
}

export function estadoVencimientoPartida(fechaVencimientoVigente: string | null, jornadaActual: string, diasAlerta: number): EstadoVencimientoPartida {
  if (fechaVencimientoVigente === null) return "NO_VENCE";
  if (fechaVencimientoVigente < jornadaActual) return "VENCIDA";
  if (fechaVencimientoVigente <= sumarDias(jornadaActual, diasAlerta)) return "POR_VENCER";
  return "VIGENTE";
}

export function diasHastaVencimiento(fechaVencimientoVigente: string, jornadaActual: string): number {
  const ms = Date.parse(`${fechaVencimientoVigente}T00:00:00Z`) - Date.parse(`${jornadaActual}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

export function textoPorVencer(fechaVencimientoVigente: string, jornadaActual: string): string {
  const dias = diasHastaVencimiento(fechaVencimientoVigente, jornadaActual);
  if (dias <= 0) return "Vence hoy";
  if (dias === 1) return "Vence mañana";
  return `Vence en ${dias} días`;
}

export const MENSAJE_VENCIDA_REQUIERE_DT = "Vencida: requiere acción del DT (reanálisis o marcar como vencida).";

export interface PartidaParaVencimiento {
  drogaClase: string;
  tieneSaldo: boolean;
  fechaVencimientoVigente: string | null;
  /** Elaborated lot follows its drugs' vencimiento and is never re-analysed itself. */
  sigueASusDrogas: boolean;
  /** Depleted drug still used by active elaborated lots must still allow re-analysis or marking. */
  lotesElaboradosConSaldo: boolean;
}

export type RechazoReanalisis = "NO_ES_DROGA" | "SIGUE_A_SUS_DROGAS" | "SIN_SALDO" | "FECHA_NO_FUTURA";

export function rechazoReanalisis(partida: PartidaParaVencimiento, fechaReanalisis: string, jornadaActual: string): RechazoReanalisis | null {
  if (partida.drogaClase !== "DROGA" || partida.fechaVencimientoVigente === null) return "NO_ES_DROGA";
  if (partida.sigueASusDrogas) return "SIGUE_A_SUS_DROGAS";
  if (!partida.tieneSaldo && !partida.lotesElaboradosConSaldo) return "SIN_SALDO";
  if (fechaReanalisis <= jornadaActual) return "FECHA_NO_FUTURA";
  return null;
}

export const MENSAJES_RECHAZO_REANALISIS: Record<RechazoReanalisis, string> = {
  NO_ES_DROGA: "Solo se puede registrar un reanálisis en una partida de droga; los excipientes y materiales conservan su vencimiento.",
  SIGUE_A_SUS_DROGAS: "Es un lote elaborado: su vencimiento sigue al de la droga con la que se hizo. Registrá el reanálisis en esa droga.",
  SIN_SALDO: "La partida no tiene saldo: ya fue marcada como vencida o se consumió por completo, y no admite reanálisis.",
  FECHA_NO_FUTURA: "La fecha de reanálisis debe ser posterior a la fecha actual.",
};

export type RechazoMarcarVencida = "NO_ES_DROGA" | "SIN_SALDO" | "NO_VENCIDA";

export function rechazoMarcarVencida(partida: PartidaParaVencimiento, jornadaActual: string): RechazoMarcarVencida | null {
  if (partida.drogaClase !== "DROGA" || partida.fechaVencimientoVigente === null) return "NO_ES_DROGA";
  if (!partida.tieneSaldo && !partida.lotesElaboradosConSaldo) return "SIN_SALDO";
  if (!(partida.fechaVencimientoVigente < jornadaActual)) return "NO_VENCIDA";
  return null;
}

export const MENSAJES_RECHAZO_MARCAR_VENCIDA: Record<RechazoMarcarVencida, string> = {
  NO_ES_DROGA: "Solo se marca como vencida una partida de droga; para un excipiente o material registrá un ajuste por vencimiento.",
  SIN_SALDO: "La partida ya no tiene saldo para descontar.",
  NO_VENCIDA: "La partida todavía no está vencida.",
};

export const OBSERVACION_MARCAR_VENCIDA = "Partida vencida: el Director Técnico la marcó como vencida y se descontó todo su saldo.";

export function observacionLoteElaboradoVencido(loteDroga: string): string {
  return `Lote elaborado descartado: el Director Técnico marcó como vencida la droga con la que se hizo (lote ${loteDroga}).`;
}

const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Como máximo ${max} caracteres.`)
    .optional()
    .transform((v) => (v ? v : undefined));

/** Password travels apart, never through this schema. */
export const reanalisisCampos = z.object({
  fechaReanalisis: fechaVencimientoLote,
  motivo: textoOpcional(500),
  respaldo: textoOpcional(200),
});

export const marcarVencidaCampos = z.object({
  observacion: textoOpcional(500),
});
