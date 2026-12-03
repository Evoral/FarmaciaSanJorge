/**
 * Sets or changes the usuario's own PIN; the inline password check serves as proof of identity.
 * Reuses `auth.password.cambiar` (granted to every role).
 * Cuentas de sector and admin-only usuarios have no PIN (openspec/specs/contrasena-temporal/spec.md, CT6/CT9).
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { DomainError } from "@/shared/errors";
import { validatePin } from "../domain/pin";
import { hashPassword, verifyPassword } from "../domain/password";
import { loadEsSoloAdministrador, loadUsuarioParaPassword, setPinHash } from "../infrastructure/usuario-repository";
import { assertPinDisponible } from "./verificacion/metodos/pin";

const configurarPinInput = z
  .object({
    passwordActual: z.string().min(1, "Ingresá tu contraseña actual."),
    pin: z.string().min(1, "Ingresá el nuevo PIN."),
    pinRepeat: z.string().min(1, "Repetí el nuevo PIN."),
  })
  .superRefine((value, ctx) => {
    if (value.pin !== value.pinRepeat) {
      ctx.addIssue({ code: "custom", path: ["pinRepeat"], message: "Los PIN no coinciden." });
    }
    for (const error of validatePin(value.pin)) {
      ctx.addIssue({ code: "custom", path: ["pin"], message: error });
    }
  });

export const configurarPinCommand = defineCommand({
  name: "auth.pin.configurar",
  permiso: "auth.password.cambiar",
  input: configurarPinInput,
  audit: { entidad: "usuario", accion: "MODIFICAR" },
  handler: async ({ tx, session, input }) => {
    const usuario = await loadUsuarioParaPassword(tx, session.usuario.id);
    if (!usuario) {
      throw new DomainError("No se pudo configurar el PIN.");
    }
    if (session.sector || usuario.esSector) {
      throw new DomainError("Las cuentas de sector no usan PIN.");
    }
    if (await loadEsSoloAdministrador(tx, session.usuario.id)) {
      throw new DomainError("El Administrador no usa PIN.");
    }

    const actualMatches = await verifyPassword(usuario.passwordHash, input.passwordActual);
    if (!actualMatches) {
      throw new DomainError("La contraseña actual no es correcta.");
    }

    await assertPinDisponible(tx, session.tenantId, session.usuario.id, input.pin);

    const pinHash = await hashPassword(input.pin);
    const now = new Date();
    await setPinHash(tx, session.usuario.id, pinHash, now);

    return {
      output: {},
      audit: {
        entidadId: session.usuario.id,
        // Never log the PIN value or its hash.
        motivo: usuario.pinHash === null ? "Configuración de PIN de reautenticación rápida por el propio usuario." : "Cambio de PIN de reautenticación rápida por el propio usuario.",
      },
    };
  },
});

export async function configurarPin(passwordActual: string, pin: string, pinRepeat: string): Promise<void> {
  await configurarPinCommand.execute({ passwordActual, pin, pinRepeat });
}
