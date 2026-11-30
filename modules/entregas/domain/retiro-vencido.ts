/** Pure rules and date arithmetic for retiro vencido (openspec/specs/retiro-vencido/spec.md RV1/RV10). */
import { ValidationError } from "@/shared/errors";
import { inicioDeJornada, jornadaDe } from "@/shared/time/jornada";
import type { EstadoReceta } from "@/modules/recetas/domain/receta";

export const DIAS_RETIRO_VENCIDO_DEFAULT = 30;

export const DIAS_RETIRO_VENCIDO_MAX = 365;

/** `0` disables expiration so no receta moves to RETIRO_VENCIDO (RV1). */
export function retiroVencidoDesactivado(dias: number): boolean {
  return dias === 0;
}

/** Defensive parser for `dias_retiro_vencido`: `"0"` is valid (disabled); invalid or missing values fall back to the default. */
export function parseDiasRetiroVencido(raw: string | null | undefined): number {
  if (raw === null || raw === undefined) return DIAS_RETIRO_VENCIDO_DEFAULT;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return DIAS_RETIRO_VENCIDO_DEFAULT;
  const dias = Number(trimmed);
  return Number.isSafeInteger(dias) && dias >= 0 && dias <= DIAS_RETIRO_VENCIDO_MAX ? dias : DIAS_RETIRO_VENCIDO_DEFAULT;
}

export function sumarDiasAJornada(jornada: string, dias: number): string {
  const [year, month, day] = jornada.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + dias)).toISOString().slice(0, 10);
}

/**
 * RV1 cutoff (`preparada_en < cutoff`): N jornadas are counted in calendar days of the tenant's time zone, not 24h blocks,
 * using `jornadaActual` (`fsj.jornada_actual`) so the job and app share the same clock. Returns `null` when N = 0.
 */
export function instanteCorteRetiroVencido(jornadaActual: string, dias: number, zonaHoraria: string): Date | null {
  if (retiroVencidoDesactivado(dias)) return null;
  return inicioDeJornada(sumarDiasAJornada(jornadaActual, 1 - dias), zonaHoraria);
}

/** RV1 check for a single receta (`jornada(preparadaEn) + N <= jornada(ahora)`). Never expires without `preparadaEn` or when N = 0. */
export function esRetiroVencido(input: { preparadaEn: Date | null; dias: number; ahora: Date; zonaHoraria: string }): boolean {
  if (input.preparadaEn === null || retiroVencidoDesactivado(input.dias)) return false;
  const jornadaPreparada = jornadaDe(input.preparadaEn, input.zonaHoraria);
  const jornadaActual = jornadaDe(input.ahora, input.zonaHoraria);
  return sumarDiasAJornada(jornadaPreparada, input.dias) <= jornadaActual;
}

export function jornadaVencimientoRetiro(input: { preparadaEn: Date | null; dias: number; zonaHoraria: string }): string | null {
  if (input.preparadaEn === null || retiroVencidoDesactivado(input.dias)) return null;
  return sumarDiasAJornada(jornadaDe(input.preparadaEn, input.zonaHoraria), input.dias);
}

export const MENSAJE_REACTIVAR_NO_VENCIDA = "La receta no está en retiro vencido.";
export const MENSAJE_REACTIVAR_ARCHIVADA = "La receta ya está archivada: no se puede reactivar.";
export const MENSAJE_REACTIVAR_REQUIERE_CO_FIRMA =
  "Hay preparados vencidos: para reactivar la receta hace falta la co-firma del Director Técnico.";

/** RV4: only a RETIRO_VENCIDO receta outside a lote de archivo can return to PREPARADA. */
export function puedeReactivar(input: { estado: EstadoReceta; loteArchivoId: string | null }): boolean {
  return input.estado === "RETIRO_VENCIDO" && input.loteArchivoId === null;
}

export function validarReactivar(input: { estado: EstadoReceta; loteArchivoId: string | null }): void {
  if (input.estado !== "RETIRO_VENCIDO") throw new ValidationError(MENSAJE_REACTIVAR_NO_VENCIDA);
  if (input.loteArchivoId !== null) throw new ValidationError(MENSAJE_REACTIVAR_ARCHIVADA);
}

/** `fechaVencimiento` (`YYYY-MM-DD`) may be null for legacy preparaciones. */
export interface PreparadoConVencimiento {
  etiqueta: string;
  fechaVencimiento: string | null;
}

export interface PreparadoVencido {
  etiqueta: string;
  fechaVencimiento: string;
}

/** RV5: preparados with `fecha_vencimiento` strictly before `jornadaActual` (expiring today is still valid; null legacy dates are not vencidos). */
export function preparadosVencidos(preparaciones: readonly PreparadoConVencimiento[], jornadaActual: string): PreparadoVencido[] {
  const vencidos: PreparadoVencido[] = [];
  for (const preparado of preparaciones) {
    if (preparado.fechaVencimiento !== null && preparado.fechaVencimiento < jornadaActual) {
      vencidos.push({ etiqueta: preparado.etiqueta, fechaVencimiento: preparado.fechaVencimiento });
    }
  }
  return vencidos;
}

export function camposFaltantesCoFirma(input: { dtUsuarioId?: string | undefined; dtPassword?: string | undefined }): string[] {
  const faltantes: string[] = [];
  if (!input.dtUsuarioId) faltantes.push("dtUsuarioId");
  if (!input.dtPassword) faltantes.push("dtPassword");
  return faltantes;
}
