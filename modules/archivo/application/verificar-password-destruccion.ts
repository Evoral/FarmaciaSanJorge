/**
 * Verifies the DT's full password (never a PIN / `pin_hash`) for destrucción steps.
 * Shares login lockout counters and audits only once lockout trips.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import type { ExecuteOptions } from "@/shared/usecase";
import { DomainError } from "@/shared/errors";
import { AUTH_POLICY } from "@/shared/auth/policy";
import { record as auditRecord } from "@/shared/audit";
import { verifyPassword } from "@/modules/auth/domain/password";
import { decideLogin } from "@/modules/auth/domain/login-policy";
import { registrarFallaPasswordEnTx, registrarExitoPasswordEnTx } from "@/modules/auth/application/en-tx/bloqueo-password";
import { cargarUsuarioParaPasswordDestruccion } from "../infrastructure/archivo-repository";

const verificarPasswordDestruccionInput = z.object({ password: z.string().min(1, "Ingresá tu contraseña.") });

export type VerificarPasswordDestruccionInput = z.infer<typeof verificarPasswordDestruccionInput>;

export type VerificarPasswordDestruccionOutput = { ok: true } | { ok: false; message: string };

export const VERIFICAR_PASSWORD_DESTRUCCION_GENERIC_ERROR = "La contraseña no es correcta, o la cuenta no puede continuar el trámite en este momento.";

export const verificarPasswordDestruccionCommand = defineCommand<VerificarPasswordDestruccionInput, VerificarPasswordDestruccionOutput>({
  name: "archivo.destruccion.verificarPassword",
  // Caller must hold archivo.destruccion.gestionar; verifies only the current session user's password.
  permiso: "archivo.destruccion.gestionar",
  input: verificarPasswordDestruccionInput,
  audit: {
    skip: true,
    reason: "Audits CONDITIONALLY (only once the lockout trips, LOGIN_FALLIDO_BLOQUEO) via a manual auditRecord call -- see this file's module doc comment.",
  },
  handler: async ({ tx, session, input }) => {
    const usuario = await cargarUsuarioParaPasswordDestruccion(tx, session.usuario.id);
    if (!usuario) {
      throw new DomainError("No se pudo confirmar la contraseña.");
    }

    const passwordMatches = await verifyPassword(usuario.passwordHash, input.password);
    const now = new Date();
    const decision = decideLogin({ found: true, estado: usuario.estado, bloqueadoHasta: usuario.bloqueadoHasta, passwordMatches, now });

    if (decision === "OK") {
      await registrarExitoPasswordEnTx(tx, session.usuario.id);
      const output: VerificarPasswordDestruccionOutput = { ok: true };
      return { output };
    }

    if (decision === "WRONG_PASSWORD") {
      const intentosFallidos = await registrarFallaPasswordEnTx(tx, session.usuario.id, {
        maxIntentos: AUTH_POLICY.maxFailedLoginAttempts,
        bloqueadoHasta: new Date(now.getTime() + AUTH_POLICY.lockoutMinutes * 60 * 1000),
      });
      const lockedOut = intentosFallidos >= AUTH_POLICY.maxFailedLoginAttempts;

      if (lockedOut) {
        await auditRecord(tx, {
          tenantId: session.tenantId,
          usuarioId: session.usuario.id,
          entidad: "usuario",
          entidadId: session.usuario.id,
          accion: TipoAccion.LOGIN_FALLIDO_BLOQUEO,
          motivo: `Bloqueo tras ${intentosFallidos} intentos fallidos consecutivos (trámite de destrucción de archivo).`,
        });
      }
    }

    const output: VerificarPasswordDestruccionOutput = { ok: false, message: VERIFICAR_PASSWORD_DESTRUCCION_GENERIC_ERROR };
    return { output };
  },
});

export async function verificarPasswordDestruccion(input: VerificarPasswordDestruccionInput, options?: ExecuteOptions): Promise<VerificarPasswordDestruccionOutput> {
  return verificarPasswordDestruccionCommand.execute(input, options);
}
