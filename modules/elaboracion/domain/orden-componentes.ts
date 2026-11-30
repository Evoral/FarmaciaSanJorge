/**
 * Canonical component order: load order (`posicion`) when present; legacy rows without `posicion`
 * sort quantity modes (TOTAL / POR_DOSIS / CONCENTRACION) first, then CS, then CSP, breaking ties by droga name.
 */
import type { ModoExpresion } from "./calcular-ficha-tecnica";

export interface ComponenteOrdenable {
  modoExpresion: ModoExpresion;
  drogaNombre: string;
  /** 0-based load order; null/omitted for legacy rows. */
  posicion?: number | null;
}

const RANGO_MODO: Readonly<Record<ModoExpresion, number>> = { TOTAL: 0, POR_DOSIS: 0, CONCENTRACION: 0, CS: 1, CSP: 2 };

function compararComponentes(a: ComponenteOrdenable, b: ComponenteOrdenable): number {
  if (a.posicion != null && b.posicion != null && a.posicion !== b.posicion) return a.posicion - b.posicion;
  return RANGO_MODO[a.modoExpresion] - RANGO_MODO[b.modoExpresion] || a.drogaNombre.localeCompare(b.drogaNombre, "es", { sensitivity: "base" });
}

export function ordenarComponentes<T extends ComponenteOrdenable>(componentes: readonly T[]): T[] {
  return [...componentes].sort(compararComponentes);
}
