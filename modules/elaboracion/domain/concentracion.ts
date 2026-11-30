/**
 * Concentration dosing math:
 * - % (no reference unit): valor per 100 base units (g or mL) of total; componente unit sets result magnitude (p/p, p/v, v/v, v/p).
 * - per unit (with reference unit, e.g. mg/mL): valor in componente's unit per 1 reference unit of total.
 */
import { Decimal, dec } from "@/shared/decimal";

/** The magnitudes a total can be expressed in for a concentration to make sense (never UNIDADES). */
export const MAGNITUDES_CONCENTRACION: ReadonlySet<string> = new Set(["MASA", "VOLUMEN"]);

interface UnidadParaConcentracion {
  tipoMagnitud: string;
  factorABase: Decimal | string | number;
}

/** Theoretical quantity in the componente's base unit; caller must validate magnitudes with `problemaConcentracion`. */
export function cantidadDesdeConcentracion(
  valor: Decimal | string | number,
  unidad: UnidadParaConcentracion,
  referencia: UnidadParaConcentracion | null,
  totalEnBase: Decimal,
): Decimal {
  if (referencia === null) return dec(valor).dividedBy(100).times(totalEnBase);
  const totalEnReferencia = totalEnBase.dividedBy(dec(referencia.factorABase));
  return dec(valor).times(dec(unidad.factorABase)).times(totalEnReferencia);
}

export type ProblemaConcentracion = "SIN_TOTAL" | "TOTAL_SIN_MAGNITUD" | "PORCENTAJE_SIN_MAGNITUD" | "REFERENCIA_OTRA_MAGNITUD";

export function problemaConcentracion(
  unidad: Pick<UnidadParaConcentracion, "tipoMagnitud">,
  referencia: Pick<UnidadParaConcentracion, "tipoMagnitud"> | null,
  total: Pick<UnidadParaConcentracion, "tipoMagnitud"> | null,
): ProblemaConcentracion | null {
  if (total === null) return "SIN_TOTAL";
  if (!MAGNITUDES_CONCENTRACION.has(total.tipoMagnitud)) return "TOTAL_SIN_MAGNITUD";
  if (referencia === null) return MAGNITUDES_CONCENTRACION.has(unidad.tipoMagnitud) ? null : "PORCENTAJE_SIN_MAGNITUD";
  return referencia.tipoMagnitud === total.tipoMagnitud ? null : "REFERENCIA_OTRA_MAGNITUD";
}

export function simboloConcentracion(simboloUnidad: string, simboloReferencia: string | null): string {
  return simboloReferencia === null ? "%" : `${simboloUnidad}/${simboloReferencia}`;
}

export function textoConcentracion(valor: { toString(): string }, simboloUnidad: string, simboloReferencia: string | null): string {
  return `${valor.toString()} ${simboloConcentracion(simboloUnidad, simboloReferencia)}`;
}

export function simboloParaMostrar(modoExpresion: string, simboloUnidad: string, simboloReferencia: string | null): string {
  return modoExpresion === "CONCENTRACION" ? simboloConcentracion(simboloUnidad, simboloReferencia) : simboloUnidad;
}
