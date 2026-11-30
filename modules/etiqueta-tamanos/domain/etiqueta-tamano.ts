/**
 * Landscape label sizes (`ancho` is the long side): the PDF page is the sheet (`etiqueta-hoja.ts`),
 * and the fixed label layout is scaled onto the chosen cell.
 */

/** Mirrors `etiqueta_tamano_*_check` DB constraints. */
export const TAMANO_MM_MIN = 10;
export const TAMANO_MM_MAX = 300;

/** Shared with zod schemas and form `maxLength` (DB column is unbounded `text`). */
export const NOMBRE_MAX_LENGTH = 80;

export interface TamanoEtiqueta {
  anchoMm: number;
  altoMm: number;
}

/** Measures are plain numbers (never Prisma `Decimal`s) so they can cross into client components. */
export interface EtiquetaTamano extends TamanoEtiqueta {
  id: string;
  nombre: string;
}

/** Default size when a print request omits one and initial tenant seed. */
export const ETIQUETA_TAMANO_PREDETERMINADO: TamanoEtiqueta = { anchoMm: 100, altoMm: 42 };

export const ETIQUETA_TAMANO_PREDETERMINADO_NOMBRE = "Estándar 100 × 42 mm";

export function dejaSinTamanoActivo(activosIds: readonly string[], id: string): boolean {
  return !activosIds.some((activoId) => activoId !== id);
}

export function tieneUnDecimal(valor: number): boolean {
  if (!Number.isFinite(valor)) return false;
  const decimos = valor * 10;
  return Math.abs(decimos - Math.round(decimos)) < 1e-9;
}

/** Validates finite value in [TAMANO_MM_MIN, TAMANO_MM_MAX] with <= 1 decimal (`numeric(5,1)`). */
export function medidaMmValida(valor: number): boolean {
  if (valor < TAMANO_MM_MIN || valor > TAMANO_MM_MAX) return false;
  return tieneUnDecimal(valor);
}

export function formatearMedidaMm(valor: number): string {
  return Number.isInteger(valor) ? String(valor) : valor.toFixed(1).replace(".", ",");
}

export function formatearMedidas(tamano: TamanoEtiqueta): string {
  return `${formatearMedidaMm(tamano.anchoMm)} × ${formatearMedidaMm(tamano.altoMm)} mm`;
}

export function formatearTamano(tamano: TamanoEtiqueta & { nombre: string }): string {
  return `${tamano.nombre} — ${formatearMedidas(tamano)}`;
}
