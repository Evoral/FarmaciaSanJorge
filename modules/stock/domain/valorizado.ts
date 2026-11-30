/**
 * `calcularValorPartida` mirrors the SQL multiplication (`cantidad_disponible * costo_unitario`)
 * as a unit-testable reference; `sumarValores` combines SQL per-droga subtotals.
 */
import { Decimal, dec } from "@/shared/decimal";

export function calcularValorPartida(cantidadDisponible: string, costoUnitario: string): string {
  return dec(cantidadDisponible).times(dec(costoUnitario)).toString();
}

export function sumarValores(valores: readonly string[]): string {
  return valores.reduce((acc: Decimal, v) => acc.plus(dec(v)), new Decimal(0)).toString();
}
