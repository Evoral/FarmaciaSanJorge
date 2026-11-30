/**
 * Print sheet rules (`openspec/specs/hoja-etiquetas/spec.md`); grid is never stored, always derived.
 * Computed in integer tenths of a mm (never float division) so exact fits do not round down or near misses round up.
 */
import { TAMANO_MM_MIN, formatearMedidaMm } from "./etiqueta-tamano";
import type { TamanoEtiqueta } from "./etiqueta-tamano";

/** Mirror `etiqueta_hoja_*_check` DB constraints. */
export const HOJA_MM_MIN = 50;
export const HOJA_MM_MAX = 500;
export const MARGEN_MM_MIN = 0;
export const MARGEN_MM_MAX = 30;

/** `margenMm` applies equally to all four sides. */
export interface HojaEtiqueta {
  anchoMm: number;
  altoMm: number;
  margenMm: number;
}

/** A4 portrait with 5 mm margin: tenant seed and fallback when no row exists. */
export const HOJA_PREDETERMINADA: HojaEtiqueta = { anchoMm: 210, altoMm: 297, margenMm: 5 };

export interface Grilla {
  columnas: number;
  filas: number;
}

/** 1-based, reading order left-to-right, top-to-bottom. */
export interface Celda {
  columna: number;
  fila: number;
}

export type CampoMedida = "anchoMm" | "altoMm";

function decimas(mm: number): number {
  return Math.round(mm * 10);
}

function cociente(dividendo: number, divisor: number): number {
  if (divisor <= 0 || dividendo <= 0) return 0;
  return (dividendo - (dividendo % divisor)) / divisor;
}

function areaUtilDecimas(hoja: HojaEtiqueta): { ancho: number; alto: number } {
  const margen = 2 * decimas(hoja.margenMm);
  return { ancho: decimas(hoja.anchoMm) - margen, alto: decimas(hoja.altoMm) - margen };
}

export function areaUtilMm(hoja: HojaEtiqueta): TamanoEtiqueta {
  const { ancho, alto } = areaUtilDecimas(hoja);
  return { anchoMm: Math.max(ancho, 0) / 10, altoMm: Math.max(alto, 0) / 10 };
}

/** R2: printable area holds at least the smallest label size (10 mm) each way. */
export function areaUtilSuficiente(hoja: HojaEtiqueta): boolean {
  const { ancho, alto } = areaUtilDecimas(hoja);
  const minimo = decimas(TAMANO_MM_MIN);
  return ancho >= minimo && alto >= minimo;
}

/** R3: `floor((ancho - 2 * margen) / ancho_etiqueta)` per axis; 0 if it does not fit. */
export function grillaHoja(hoja: HojaEtiqueta, tamano: TamanoEtiqueta): Grilla {
  const util = areaUtilDecimas(hoja);
  return { columnas: cociente(util.ancho, decimas(tamano.anchoMm)), filas: cociente(util.alto, decimas(tamano.altoMm)) };
}

export function etiquetasPorHoja(grilla: Grilla): number {
  return grilla.columnas * grilla.filas;
}

/** R5: fits when at least 1 etiqueta fits in each direction. */
export function entraEnHoja(hoja: HojaEtiqueta, tamano: TamanoEtiqueta): boolean {
  const grilla = grillaHoja(hoja, tamano);
  return grilla.columnas >= 1 && grilla.filas >= 1;
}

export function camposQueNoEntran(hoja: HojaEtiqueta, tamano: TamanoEtiqueta): CampoMedida[] {
  const grilla = grillaHoja(hoja, tamano);
  const campos: CampoMedida[] = [];
  if (grilla.columnas < 1) campos.push("anchoMm");
  if (grilla.filas < 1) campos.push("altoMm");
  return campos;
}

export function tamanosQueNoEntran<T extends TamanoEtiqueta>(hoja: HojaEtiqueta, tamanos: readonly T[]): T[] {
  return tamanos.filter((tamano) => !entraEnHoja(hoja, tamano));
}

/** R4: top-left corner of cell in mm; leftover space distributed symmetrically with at least `margenMm` at edges. */
export function posicionCelda(hoja: HojaEtiqueta, tamano: TamanoEtiqueta, celda: Celda): { xMm: number; yMm: number } {
  const margen = decimas(hoja.margenMm);
  const grilla = grillaHoja(hoja, tamano);
  const x = repartoEje(decimas(hoja.anchoMm), margen, decimas(tamano.anchoMm), grilla.columnas);
  const y = repartoEje(decimas(hoja.altoMm), margen, decimas(tamano.altoMm), grilla.filas);
  return { xMm: (x.inicio + (celda.columna - 1) * x.paso) / 10, yMm: (y.inicio + (celda.fila - 1) * y.paso) / 10 };
}

/**
 * R3: distributes leftover axis room symmetrically (equal spaces if >= `margen`, else `margen` at edges and equal gaps between).
 * Result may be fractional for drawing placement; grid count stays integer.
 */
function repartoEje(total: number, margen: number, medida: number, n: number): { inicio: number; paso: number } {
  if (n < 1) return { inicio: margen, paso: medida };
  const sobra = total - n * medida;
  const parejo = sobra / (n + 1);
  if (parejo >= margen) return { inicio: parejo, paso: medida + parejo };
  return { inicio: margen, paso: medida + (sobra - 2 * margen) / (n - 1) };
}

export function celdaValida(grilla: Grilla, celda: { columna: number; fila: number }): boolean {
  return Number.isInteger(celda.columna) && Number.isInteger(celda.fila) && celda.columna >= 1 && celda.columna <= grilla.columnas && celda.fila >= 1 && celda.fila <= grilla.filas;
}

/** R8: keeps `celda` if still in grid, else `{ 1, 1 }`. */
export function conservarCelda(grilla: Grilla, celda: Celda): Celda {
  return celdaValida(grilla, celda) ? celda : { columna: 1, fila: 1 };
}

/** R11: next cell in reading order, wrapping to `{ 1, 1 }`. */
export function siguienteCelda(grilla: Grilla, celda: Celda): Celda {
  if (celda.columna < grilla.columnas) return { columna: celda.columna + 1, fila: celda.fila };
  if (celda.fila < grilla.filas) return { columna: 1, fila: celda.fila + 1 };
  return { columna: 1, fila: 1 };
}

export function nombreHoja(hoja: Pick<HojaEtiqueta, "anchoMm" | "altoMm">): string | null {
  if (hoja.anchoMm === 210 && hoja.altoMm === 297) return "A4 vertical";
  if (hoja.anchoMm === 297 && hoja.altoMm === 210) return "A4 horizontal";
  return null;
}

export function formatearHoja(hoja: HojaEtiqueta): string {
  const medidas = `${formatearMedidaMm(hoja.anchoMm)} × ${formatearMedidaMm(hoja.altoMm)} mm, margen ${formatearMedidaMm(hoja.margenMm)} mm`;
  const nombre = nombreHoja(hoja);
  return nombre ? `${nombre} — ${medidas}` : medidas;
}

export function formatearCapacidad(grilla: Grilla): string {
  return `${grilla.columnas} × ${grilla.filas} = ${etiquetasPorHoja(grilla)} por hoja`;
}

export function resumenGrilla(grilla: Grilla): string {
  const total = etiquetasPorHoja(grilla);
  const columnas = grilla.columnas === 1 ? "columna" : "columnas";
  const filas = grilla.filas === 1 ? "fila" : "filas";
  const etiquetas = total === 1 ? "etiqueta" : "etiquetas";
  return `${grilla.columnas} ${columnas} × ${grilla.filas} ${filas} · ${total} ${etiquetas} por hoja`;
}

export function formatearCelda(celda: Celda): string {
  return `Columna ${celda.columna}, fila ${celda.fila}`;
}
