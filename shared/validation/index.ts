/** Shared zod primitives for server-edge input validation. */
import { z } from "zod";
import { Decimal } from "decimal.js";
import { interpretarNumero } from "@/shared/decimal/numero-ingresado";
import { finDeMes } from "@/shared/time/vencimiento-lote";

export const nonEmptyString = z
  .string()
  .trim()
  .min(1, "Este campo no puede estar vacío.");

const FECHA_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

export function esFechaIso(value: string): boolean {
  const match = FECHA_ISO.exec(value);
  if (!match) return false;
  const [, year, month, day] = match.map(Number) as [number, number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Valid calendar `YYYY-MM-DD` string (spec fechas-entrada FE1). */
export const fechaIso = z
  .string()
  .trim()
  // `abort`: a malformed value gets the shape message only, not the calendar one too.
  .regex(/^\d{4}-\d{2}-\d{2}$/, { message: "Debe ser una fecha en formato AAAA-MM-DD.", abort: true })
  .refine(esFechaIso, "Debe ser una fecha que exista en el calendario.");

/** Normalized to the month's last day (shared/time/vencimiento-lote.ts). */
export const fechaVencimientoLote = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}(-\d{2})?$/, { message: "Debe ser un mes en formato AAAA-MM.", abort: true })
  .transform(finDeMes)
  .refine(esFechaIso, "Debe ser un mes que exista en el calendario.");

/** Returns the date if valid, or `undefined` to ignore an invalid filter param (FE2). */
export function filtroFechaIso(value: string | undefined): string | undefined {
  return value !== undefined && esFechaIso(value) ? value : undefined;
}

export function textoOpcional(max?: number) {
  const texto = max === undefined ? z.string().trim() : z.string().trim().max(max);
  return texto.nullish().transform((value) => value || null);
}

export const uuid = z.string().uuid("Debe ser un identificador válido.");

/** Normalized (trimmed + lowercased) so app comparisons match Postgres `citext`. */
export const email = z
  .string()
  .trim()
  .toLowerCase()
  .email("Debe ser un email válido.");

/**
 * Parses user-typed decimal strings (shared/decimal/numero-ingresado.ts) into
 * finite `Decimal`s; avoids JS `number` precision loss.
 */
export const decimalString = z
  .string()
  .trim()
  .min(1, "Este campo no puede estar vacío.")
  .transform((value, ctx) => {
    const numero = interpretarNumero(value);
    if (!numero.ok) {
      ctx.addIssue({ code: "custom", message: numero.mensaje });
      return z.NEVER;
    }
    const parsed = new Decimal(numero.valor);
    if (!parsed.isFinite()) {
      ctx.addIssue({ code: "custom", message: "Debe ser un número decimal finito." });
      return z.NEVER;
    }
    return parsed;
  });

export const positiveDecimalString = decimalString.refine((value) => value.greaterThan(0), {
  message: "Debe ser mayor que cero.",
});

export const nonNegativeDecimalString = decimalString.refine((value) => !value.isNegative(), {
  message: "Debe ser cero o mayor.",
});
