/**
 * Health-adjacent data (Ley 25.326): never log or expose in URLs/query strings.
 * DB check constraints only validate digit length; the AFIP CUIL check digit runs here.
 */
import { z } from "zod";
import { digitoVerificadorAfipValido } from "@/shared/validation/digito-verificador";
import { dniValido, MENSAJE_DNI_INVALIDO, normalizarDni } from "@/shared/validation/dni";

function soloDigitos(value: string): string {
  return value.replace(/[^0-9]/g, "");
}

export const cuilOpcional = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((value, ctx) => {
    if (!value || value.length === 0) return null;
    const digits = soloDigitos(value);
    if (!/^[0-9]{11}$/.test(digits)) {
      ctx.addIssue({ code: "custom", message: "El CUIL debe tener 11 dígitos." });
      return z.NEVER;
    }
    if (!digitoVerificadorAfipValido(digits)) {
      ctx.addIssue({ code: "custom", message: "El CUIL no es válido: el dígito verificador no coincide." });
      return z.NEVER;
    }
    return digits;
  });

/** Kept for edición and receta import: pacientes created before DNI was mandatory may lack one (openspec/specs/dni-obligatorio/spec.md). */
export const dniOpcional = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((value, ctx) => {
    if (!value || value.length === 0) return null;
    const digits = normalizarDni(value);
    if (!dniValido(digits)) {
      ctx.addIssue({ code: "custom", message: MENSAJE_DNI_INVALIDO });
      return z.NEVER;
    }
    return digits;
  });

/** Mandatory on alta (openspec/specs/dni-obligatorio/spec.md); wire shape stays optional so a missing value reports on the field instead of as a type error. */
export const dniObligatorio = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((value, ctx) => {
    if (!value || value.length === 0) {
      ctx.addIssue({ code: "custom", message: "Ingresá el DNI del paciente." });
      return z.NEVER;
    }
    const digits = normalizarDni(value);
    if (!dniValido(digits)) {
      ctx.addIssue({ code: "custom", message: MENSAJE_DNI_INVALIDO });
      return z.NEVER;
    }
    return digits;
  });

export { soloDigitos };

/** Same cap as receta's MAX_DOMICILIO_PACIENTE (openspec/specs/domicilios/spec.md). */
export const MAX_DOMICILIO = 300;

/** Empty string normalizes to null; omitted stays undefined so callers can distinguish absent from cleared (openspec/specs/domicilios/spec.md). */
export const domicilioOpcional = z
  .string()
  .trim()
  .max(MAX_DOMICILIO, `El domicilio no puede superar los ${MAX_DOMICILIO} caracteres.`)
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null))
  .optional();
