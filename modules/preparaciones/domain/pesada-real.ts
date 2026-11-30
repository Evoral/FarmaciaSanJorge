/**
 * Pesada real (openspec/specs/pesada-real/spec.md): physical quantities in the línea's unit.
 * Prefill rounds half-up to precision_balanza (exact below 1 division, openspec/changes/lotes-elaborados);
 * tolerance is max(esperada * %, 1 division) so it is never stricter than the balance.
 */
import { Decimal, dec } from "@/shared/decimal";

/** Returns the unit weighed on the balance: `unidadStock` (MASA) for `ACTIVIDAD` (U.I.) lines, otherwise `unidadLinea`. */
export function unidadDePesada<U extends { tipoMagnitud: string; factorABase: Decimal | string }>(
  unidadLinea: U,
  unidadStock: U,
): U {
  return unidadLinea.tipoMagnitud === "ACTIVIDAD" ? unidadStock : unidadLinea;
}

export function precisionDeLinea(unidad: { tipoMagnitud: string; factorABase: Decimal | string }, precisionBalanzaGramos: Decimal | string): Decimal | null {
  if (unidad.tipoMagnitud !== "MASA") return null;
  // GRAMO is MASA's base unit (factor 1): a línea unit with factor f holds 1 / f of the base per unit.
  return dec(precisionBalanzaGramos).dividedBy(dec(unidad.factorABase));
}

export function redondearABalanza(cantidad: Decimal | string, precision: Decimal | null): Decimal {
  const valor = dec(cantidad);
  if (!precision || !precision.greaterThan(0)) return valor;
  return valor.toNearest(precision, Decimal.ROUND_HALF_UP);
}

export function bajoLaBalanza(esperada: Decimal | string, precision: Decimal | null): boolean {
  if (!precision || !precision.greaterThan(0)) return false;
  return dec(esperada).lessThan(precision);
}

export function sugerenciaPesadaReal(esperada: Decimal | string, precision: Decimal | null): Decimal {
  return bajoLaBalanza(esperada, precision) ? dec(esperada) : redondearABalanza(esperada, precision);
}

export interface EvaluacionPesada {
  margen: Decimal;
  desvio: Decimal;
  desvioPorcentaje: Decimal;
  fueraDeTolerancia: boolean;
}

export function evaluarPesada(
  real: Decimal | string,
  esperada: Decimal | string,
  toleranciaPorcentaje: Decimal | string,
  precision: Decimal | null,
): EvaluacionPesada {
  const r = dec(real);
  const e = dec(esperada);
  const margen = Decimal.max(e.times(dec(toleranciaPorcentaje)).dividedBy(100), precision ?? 0);
  const desvio = r.minus(e);
  return {
    margen,
    desvio,
    desvioPorcentaje: e.greaterThan(0) ? desvio.dividedBy(e).times(100).toDecimalPlaces(2) : dec(0),
    fueraDeTolerancia: desvio.abs().greaterThan(margen),
  };
}
