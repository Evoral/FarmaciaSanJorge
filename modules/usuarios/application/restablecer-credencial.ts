/**
 * Sets a new temporary password (definitive for cuentas de sector, openspec/specs/cuentas-de-sector/spec.md),
 * clears login locks, revokes sessions, and keeps PIN untouched (CT5, openspec/specs/contrasena-temporal/spec.md).
 * PENDIENTE_ACTIVACION becomes ACTIVO; SUSPENDIDO stays SUSPENDIDO.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { DomainError, NotFoundError, ValidationError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { hashPassword } from "@/modules/auth/domain/password";
import { revokeAllSesionesForUsuarioInTx } from "@/modules/auth/application/revoke-session";
import { esAccionSobreSiMismo } from "../domain/reglas-admin";
import type { EstadoUsuario } from "../domain/estado-usuario";
import { lockUsuarioYAdministradoresActivos } from "../infrastructure/admin-guard";
import { loadUsuarioParaAccion, cambiarEstadoUsuario, restablecerPasswordTemporal } from "../infrastructure/usuario-repository";
import { erroresDePasswordAsignada, passwordTemporalFields, refinarPasswordTemporal } from "./password-temporal";

const restablecerCredencialInput = z.object({ usuarioId: uuid, ...passwordTemporalFields }).superRefine(refinarPasswordTemporal);

export type RestablecerCredencialInput = z.infer<typeof restablecerCredencialInput>;

export const restablecerCredencialCommand = defineCommand({
  name: "usuarios.credencial.restablecer",
  permiso: "usuarios.credencial.restablecer",
  input: restablecerCredencialInput,
  audit: { entidad: "usuario", accion: "RESTABLECER_CREDENCIAL" },
  handler: async ({ tx, session, input }) => {
    if (esAccionSobreSiMismo(session.usuario.id, input.usuarioId)) {
      throw new DomainError("No podés restablecer tu propia credencial.");
    }

    // Lock before reading so estadoAnterior is read from a serialized snapshot.
    await lockUsuarioYAdministradoresActivos(tx, session.tenantId, input.usuarioId);

    const actual = await loadUsuarioParaAccion(tx, session.tenantId, input.usuarioId);
    if (!actual) throw new NotFoundError("Usuario no encontrado.");

    if (actual.estado === "BAJA") {
      throw new DomainError("El usuario está dado de baja. La baja es definitiva y no admite restablecimiento de credencial.");
    }

    // Zod applied the temporary policy; cuentas de sector require the full policy.
    const [errorDePolitica] = actual.esSector ? erroresDePasswordAsignada(input.passwordTemporal, true) : [];
    if (errorDePolitica) {
      throw new ValidationError(errorDePolitica, { fields: ["passwordTemporal"] });
    }

    const now = new Date();
    const passwordHash = await hashPassword(input.passwordTemporal);
    await restablecerPasswordTemporal(tx, input.usuarioId, passwordHash, !actual.esSector);

    let estadoResultante: EstadoUsuario = actual.estado;
    if (actual.estado === "PENDIENTE_ACTIVACION") {
      estadoResultante = "ACTIVO";
      await cambiarEstadoUsuario(tx, {
        tenantId: session.tenantId,
        usuarioId: input.usuarioId,
        estadoAnterior: actual.estado,
        estadoNuevo: estadoResultante,
        motivo: "Contraseña temporal asignada: el usuario pasa a Activo.",
        cambiadoPorId: session.usuario.id,
        now,
      });
    }

    await revokeAllSesionesForUsuarioInTx(tx, session.tenantId, input.usuarioId, now);

    return {
      output: { estado: estadoResultante, esSector: actual.esSector },
      audit: {
        entidadId: input.usuarioId,
        valorAnterior: { estado: actual.estado },
        // Never audit the password or its hash (CT1).
        valorNuevo: { estado: estadoResultante },
      },
    };
  },
});

export async function restablecerCredencial(input: RestablecerCredencialInput): Promise<{ esSector: boolean }> {
  const { esSector } = await restablecerCredencialCommand.execute(input);
  return { esSector };
}
