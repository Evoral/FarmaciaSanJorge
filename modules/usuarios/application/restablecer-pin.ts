/**
 * Clears a usuario's PIN without touching password, estado, roles, or sessions (openspec/specs/contrasena-temporal/spec.md).
 * Mandatory PIN setup is re-triggered by `derivarPasosPendientes` on the next request.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { esAccionSobreSiMismo } from "../domain/reglas-admin";
import { lockUsuarioYAdministradoresActivos } from "../infrastructure/admin-guard";
import { limpiarPin, loadUsuarioParaRestablecerPin } from "../infrastructure/usuario-repository";

const restablecerPinInput = z.object({ usuarioId: uuid });

export type RestablecerPinInput = z.infer<typeof restablecerPinInput>;

export const restablecerPinCommand = defineCommand({
  name: "usuarios.pin.restablecer",
  permiso: "usuarios.credencial.restablecer",
  input: restablecerPinInput,
  audit: { entidad: "usuario", accion: "RESTABLECER_CREDENCIAL" },
  handler: async ({ tx, session, input }) => {
    if (esAccionSobreSiMismo(session.usuario.id, input.usuarioId)) {
      throw new DomainError("No podés restablecer tu propio PIN. Cambialo desde Mi cuenta.");
    }

    // Lock before reading so concurrent calls serialize instead of emitting duplicate audit rows.
    await lockUsuarioYAdministradoresActivos(tx, session.tenantId, input.usuarioId);

    const actual = await loadUsuarioParaRestablecerPin(tx, session.tenantId, input.usuarioId);
    if (!actual) throw new NotFoundError("Usuario no encontrado.");

    if (actual.estado === "BAJA") {
      throw new DomainError("El usuario está dado de baja. La baja es definitiva y no admite restablecimiento de PIN.");
    }
    if (actual.esSector) {
      throw new DomainError("Las cuentas de sector no usan PIN.");
    }
    if (actual.soloAdministrador) {
      throw new DomainError("El Administrador no usa PIN.");
    }
    if (!actual.tienePin) {
      throw new DomainError("El usuario no tiene un PIN configurado.");
    }

    await limpiarPin(tx, input.usuarioId, new Date());

    return {
      output: {},
      audit: {
        entidadId: input.usuarioId,
        motivo: "Restablecimiento de PIN por el Administrador.",
        // Never audit the PIN or its hash (RP7).
        valorAnterior: { pinBloqueado: actual.pinBloqueado },
        valorNuevo: { pin: "restablecido", pinBloqueado: false },
      },
    };
  },
});

export async function restablecerPin(input: RestablecerPinInput): Promise<void> {
  await restablecerPinCommand.execute(input);
}
