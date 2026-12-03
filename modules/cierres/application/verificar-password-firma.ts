/**
 * Separate `defineCommand` (instead of `requireRecentReauth`) because signing requires the DT's full password
 * (never a PIN or recent PIN re-auth). Runs in its own transaction and returns `{ ok: false }` instead of throwing
 * on bad credentials so failed-attempt lockout writes are not rolled back.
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
import { cargarUsuarioParaPasswordFirma } from "../infrastructure/password-firma-repository";

const verificarPasswordFirmaInput = z.object({ password: z.string().min(1, "Ingresá tu contraseña.") });

export type VerificarPasswordFirmaInput = z.infer<typeof verificarPasswordFirmaInput>;

export type VerificarPasswordFirmaOutput = { ok: true } | { ok: false; message: string };

export const VERIFICAR_PASSWORD_FIRMA_GENERIC_ERROR = "La contraseña no es correcta, o la cuenta no puede firmar en este momento.";

export const verificarPasswordFirmaCommand = defineCommand<VerificarPasswordFirmaInput, VerificarPasswordFirmaOutput>({
  name: "cierres.jornada.verificarPasswordFirma",
  // Only verifies the session's own usuario (must hold cierres.firmar).
  permiso: "cierres.firmar",
  input: verificarPasswordFirmaInput,
  audit: {
    skip: true,
    reason: "Audits CONDITIONALLY (only once the lockout trips, LOGIN_FALLIDO_BLOQUEO) via a manual auditRecord call -- see this file's module doc comment.",
  },
  handler: async ({ tx, session, input }) => {
    const usuario = await cargarUsuarioParaPasswordFirma(tx, session.usuario.id);
    if (!usuario) {
      // Other failure branches return instead of throwing so failed-attempt lockout writes are not rolled back.
      throw new DomainError("No se pudo confirmar la contraseña.");
    }

    const passwordMatches = await verifyPassword(usuario.passwordHash, input.password);
    const now = new Date();
    const decision = decideLogin({ found: true, estado: usuario.estado, bloqueadoHasta: usuario.bloqueadoHasta, passwordMatches, now });

    if (decision === "OK") {
      await registrarExitoPasswordEnTx(tx, session.usuario.id);
      const output: VerificarPasswordFirmaOutput = { ok: true };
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
          motivo: `Bloqueo tras ${intentosFallidos} intentos fallidos consecutivos (firma de cierre diario).`,
        });
      }
    }

    // Collapse LOCKED / INACTIVE / WRONG_PASSWORD into one message and return (do not throw) so the lockout write commits.
    const output: VerificarPasswordFirmaOutput = { ok: false, message: VERIFICAR_PASSWORD_FIRMA_GENERIC_ERROR };
    return { output };
  },
});

export async function verificarPasswordFirma(input: VerificarPasswordFirmaInput, options?: ExecuteOptions): Promise<VerificarPasswordFirmaOutput> {
  return verificarPasswordFirmaCommand.execute(input, options);
}
