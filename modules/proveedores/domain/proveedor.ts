import { z } from "zod";
import { digitoVerificadorAfipValido } from "@/shared/validation/digito-verificador";

const CUIT_FORMATO = /^([0-9]{2})-?([0-9]{8})-?([0-9])$/;

function normalizarCuit(cuit: string): string | null {
  const match = CUIT_FORMATO.exec(cuit.trim());
  if (!match) return null;
  return `${match[1]}${match[2]}${match[3]}`;
}

export function cuitDigitoVerificadorValido(cuit: string): boolean {
  const digits = normalizarCuit(cuit);
  if (!digits) return false;
  return digitoVerificadorAfipValido(digits);
}

/**
 * Normalizes to 11 raw digits on output because the DB CHECK requires that exact
 * shape; the UI accepts optional hyphens on input and formats with hyphens on display.
 */
export const cuitString = z
  .string()
  .trim()
  .refine((value) => CUIT_FORMATO.test(value), { message: "El CUIT debe tener 11 dígitos (formato XX-XXXXXXXX-X)." })
  .refine((value) => cuitDigitoVerificadorValido(value), { message: "El CUIT no es válido: el dígito verificador no coincide." })
  .transform((value) => normalizarCuit(value) as string);

/** Formats an 11-digit CUIT as `XX-XXXXXXXX-X`; leaves other values unchanged for unvalidated form input. */
export function formatCuit(cuit: string): string {
  const digits = cuit.trim();
  if (!/^[0-9]{11}$/.test(digits)) return cuit;
  return `${digits.slice(0, 2)}-${digits.slice(2, 10)}-${digits.slice(10)}`;
}
