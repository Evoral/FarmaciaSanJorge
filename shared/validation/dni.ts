/** Argentine DNI: 7-8 digits only (no separators or check digit), matching uniqueness checks. */
export function normalizarDni(value: string): string {
  return value.replace(/[^0-9]/g, "");
}

/** 7-8 digits (matches DB format check). */
export function dniValido(digits: string): boolean {
  return /^[0-9]{7,8}$/.test(digits);
}

export const MENSAJE_DNI_INVALIDO = "El DNI debe tener 7 u 8 dígitos.";
