import { AUTH_POLICY } from "@/shared/auth/policy";

const PIN_PATTERN = new RegExp(`^\\d{${AUTH_POLICY.pinLength}}$`);

export function isValidPinFormat(pin: string): boolean {
  return PIN_PATTERN.test(pin);
}

function isAllSameDigit(digits: number[]): boolean {
  return digits.every((d) => d === digits[0]);
}

function isSequential(digits: number[]): boolean {
  const ascending = digits.every((d, i) => i === 0 || d === digits[i - 1] + 1);
  const descending = digits.every((d, i) => i === 0 || d === digits[i - 1] - 1);
  return ascending || descending;
}

/** Callers must validate format with `isValidPinFormat` first (assumes numeric characters only). */
export function isTrivialPin(pin: string): boolean {
  const digits = pin.split("").map(Number);
  return isAllSameDigit(digits) || isSequential(digits);
}

/** Collects all violated rules at once, except skipping triviality on invalid-format input (which assumes numeric digits). */
export function validatePin(pin: string): string[] {
  const errors: string[] = [];
  if (!isValidPinFormat(pin)) {
    errors.push(`El PIN debe tener exactamente ${AUTH_POLICY.pinLength} dígitos numéricos.`);
    return errors;
  }
  if (isTrivialPin(pin)) {
    errors.push("El PIN no puede ser un valor trivial (todos los dígitos iguales o una secuencia consecutiva).");
  }
  return errors;
}
