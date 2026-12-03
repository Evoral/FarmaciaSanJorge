/**
 * Mandatory first-time PIN setup (openspec/specs/contrasena-temporal/spec.md, step 2).
 * Opts into `permitirPasosPendientes` and reads preconditions from the DB row inside the transaction, never from the session snapshot.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { DomainError } from "@/shared/errors";
import { validatePin } from "../domain/pin";
import { hashPassword } from "../domain/password";
import { loadEsSoloAdministrador, loadUsuarioParaPassword, setPinHash } from "../infrastructure/usuario-repository";
import { assertPinDisponible } from "./verificacion/metodos/pin";

const configurarPinObligatorioInput = z
  .object({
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

export const configurarPinObligatorioCommand = defineCommand({
  name: "auth.pin.configurarObligatorio",
  permiso: "auth.password.cambiar",
  permitirPasosPendientes: true,
  input: configurarPinObligatorioInput,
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
    if (usuario.debeCambiarPassword) {
      throw new DomainError("Primero tenés que cambiar tu contraseña temporal.");
    }
    if (usuario.pinHash !== null) {
      throw new DomainError("Ya tenés un PIN configurado. Podés cambiarlo desde «Mi cuenta».");
    }

    await assertPinDisponible(tx, session.tenantId, session.usuario.id, input.pin);

    const pinHash = await hashPassword(input.pin);
    await setPinHash(tx, session.usuario.id, pinHash, new Date());

    return {
      output: {},
      audit: {
        entidadId: session.usuario.id,
        // Never log the PIN value or its hash.
        motivo: "Configuración de PIN de reautenticación rápida por el propio usuario.",
      },
    };
  },
});

export async function configurarPinObligatorio(pin: string, pinRepeat: string): Promise<void> {
  await configurarPinObligatorioCommand.execute({ pin, pinRepeat });
}
