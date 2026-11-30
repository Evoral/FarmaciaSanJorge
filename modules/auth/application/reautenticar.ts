/**
 * Step-up re-authentication (`password` or `pin`). Reuses `auth.login` (granted to every role) since `fsj.permiso` has no dedicated step-up code.
 *
 * The handler returns `{ ok: false }` instead of throwing on expected rejections so `defineCommand`'s transaction commits `recordPinFailure` / `pin_bloqueado`;
 * the exported `reautenticar()` wrapper converts `{ ok: false }` to `DomainError` for callers.
 *
 * `pin_hash` is only ever verified here and in `./identificador-pin.ts` (never for login, password change, credential reset, or DT co-firma).
 * A successful password re-auth resets and unblocks the PIN (`resetPinLockout`).
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { DomainError } from "@/shared/errors";
import { AUTH_POLICY } from "@/shared/auth/policy";
import { record as auditRecord, TipoAccion } from "@/shared/audit";
import { verifyPassword } from "../domain/password";
import { decidePinReauth } from "../domain/pin-reauth-policy";
import { loadUsuarioParaPassword, loadPinEstado, resetPinLockout, recordPinFailure } from "../infrastructure/usuario-repository";
import { marcarReautenticada } from "../infrastructure/session-repository";

const reautenticarInput = z.union([
  z.object({ password: z.string().min(1, "Ingresá tu contraseña.") }),
  z.object({ pin: z.string().min(1, "Ingresá tu PIN.") }),
]);

export type ReautenticarInput = z.infer<typeof reautenticarInput>;

type ReautenticarOutput = { ok: true; reautenticadaEn: Date } | { ok: false; message: string };

export const reautenticarCommand = defineCommand<ReautenticarInput, ReautenticarOutput>({
  name: "auth.reautenticar",
  permiso: "auth.login",
  input: reautenticarInput,
  audit: {
    skip: true,
    reason: "Step-up itself is a precondition for other commands, not a distinct M02 audit event; a PIN reaching pin_bloqueado is audited manually inside the handler instead.",
  },
  handler: async ({ tx, session, input }) => {
    const now = new Date();

    if ("password" in input) {
      const usuario = await loadUsuarioParaPassword(tx, session.usuario.id);
      if (!usuario) {
        throw new DomainError("No se pudo confirmar la contraseña.");
      }

      const matches = await verifyPassword(usuario.passwordHash, input.password);
      if (!matches) {
        const output: ReautenticarOutput = { ok: false, message: "La contraseña no es correcta." };
        return { output };
      }

      await marcarReautenticada(tx, session.sesionId, now);
      await resetPinLockout(tx, session.usuario.id);

      const output: ReautenticarOutput = { ok: true, reautenticadaEn: now };
      return { output };
    }

    const pinEstado = await loadPinEstado(tx, session.usuario.id);
    if (!pinEstado) {
      throw new DomainError("No se pudo confirmar el PIN.");
    }

    // Always run argon2 verification even with no PIN or blocked PIN (dummy hash fallback) to avoid timing leaks.
    const pinMatches = await verifyPassword(pinEstado.pinHash, input.pin);
    const decision = decidePinReauth({ pinHash: pinEstado.pinHash, pinBloqueado: pinEstado.pinBloqueado, pinMatches });

    if (decision === "OK") {
      await marcarReautenticada(tx, session.sesionId, now);
      await resetPinLockout(tx, session.usuario.id);
      const output: ReautenticarOutput = { ok: true, reautenticadaEn: now };
      return { output };
    }

    if (decision === "WRONG_PIN") {
      const pinIntentosFallidos = await recordPinFailure(tx, session.usuario.id, AUTH_POLICY.maxFailedPinAttempts);
      const pinBloqueado = pinIntentosFallidos >= AUTH_POLICY.maxFailedPinAttempts;

      if (pinBloqueado) {
        // INV-A01: only PIN lockouts are audited, authored by the session's own usuario.
        await auditRecord(tx, {
          tenantId: session.tenantId,
          usuarioId: session.usuario.id,
          entidad: "usuario",
          entidadId: session.usuario.id,
          accion: TipoAccion.MODIFICAR,
          motivo: `PIN bloqueado tras ${pinIntentosFallidos} intentos fallidos consecutivos.`,
        });
      }

      const output: ReautenticarOutput = { ok: false, message: "El PIN no es correcto." };
      return { output };
    }

    if (decision === "BLOCKED") {
      const output: ReautenticarOutput = { ok: false, message: "El PIN está bloqueado. Reautenticate con tu contraseña." };
      return { output };
    }

    const output: ReautenticarOutput = { ok: false, message: "No tenés un PIN configurado. Usá tu contraseña." };
    return { output };
  },
});

export async function reautenticar(input: ReautenticarInput): Promise<{ reautenticadaEn: Date }> {
  const result = await reautenticarCommand.execute(input);
  if (!result.ok) {
    throw new DomainError(result.message);
  }
  return { reautenticadaEn: result.reautenticadaEn };
}
