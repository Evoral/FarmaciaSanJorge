/** Rejects scientific notation/hex via `interpretarNumero` and enforces at most 1 decimal. */
import { z } from "zod";
import { interpretarNumero } from "@/shared/decimal/numero-ingresado";
import { TAMANO_MM_MAX, TAMANO_MM_MIN, tieneUnDecimal } from "../domain/etiqueta-tamano";

export function medidaMmEnRango(min: number, max: number) {
  return z
    .union([z.number(), z.string()])
    .transform((valor, ctx) => {
      if (typeof valor === "number") return valor;
      const numero = interpretarNumero(valor);
      if (!numero.ok) {
        ctx.addIssue({ code: "custom", message: numero.mensaje });
        return z.NEVER;
      }
      return Number(numero.valor);
    })
    .refine((valor) => Number.isFinite(valor), { message: "Debe ser un número válido." })
    .refine((valor) => valor < min || valor > max || tieneUnDecimal(valor), { message: "Use como máximo un decimal." })
    .refine((valor) => valor >= min && valor <= max, { message: `Debe estar entre ${min} y ${max} mm.` });
}

export const medidaMmInput = medidaMmEnRango(TAMANO_MM_MIN, TAMANO_MM_MAX);
