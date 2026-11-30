/**
 * Shared password-pair validation (openspec/specs/contrasena-temporal/spec.md).
 * Cuentas de sector use the full policy because their password is definitive (openspec/specs/cuentas-de-sector/spec.md).
 */
import { z } from "zod";
import { validatePassword, validateTemporaryPassword } from "@/shared/auth/policy";

export const passwordTemporalFields = {
  passwordTemporal: z.string(),
  passwordTemporalRepeat: z.string(),
};

export function erroresDePasswordAsignada(password: string, esSector: boolean): string[] {
  return esSector ? validatePassword(password) : validateTemporaryPassword(password);
}

export function refinarPasswordTemporal(value: { passwordTemporal: string; passwordTemporalRepeat: string }, ctx: z.RefinementCtx, esSector = false): void {
  if (value.passwordTemporal !== value.passwordTemporalRepeat) {
    ctx.addIssue({ code: "custom", path: ["passwordTemporalRepeat"], message: "Las contraseñas no coinciden." });
  }
  for (const error of erroresDePasswordAsignada(value.passwordTemporal, esSector)) {
    ctx.addIssue({ code: "custom", path: ["passwordTemporal"], message: error });
  }
}
