/**
 * Decimal arithmetic for quantities and money. IEEE-754 `number` is avoided
 * to prevent float precision loss; values map to Postgres `numeric`.
 */
import { Decimal } from "decimal.js";

Decimal.set({
  precision: 34, // generous for pharmaceutical quantities (mg/mL dilutions) and currency
  rounding: Decimal.ROUND_HALF_UP,
});

export { Decimal };

/** Parses a string/number into a `Decimal`; callers should validate with zod first. */
export function dec(value: string | number | Decimal): Decimal {
  return new Decimal(value);
}

export function isPositive(value: Decimal): boolean {
  return value.greaterThan(0);
}

export function isNonNegative(value: Decimal): boolean {
  return value.greaterThanOrEqualTo(0);
}
