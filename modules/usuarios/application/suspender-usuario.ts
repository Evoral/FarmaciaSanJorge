/** Suspends an ACTIVO usuario and revokes all open sessions immediately so active sessions cannot continue. */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { uuid, nonEmptyString } from "@/shared/validation";
import { revokeAllSesionesForUsuarioInTx } from "@/modules/auth/application/revoke-session";
import { esAccionSobreSiMismo, quedariaSinAdministradores } from "../domain/reglas-admin";
import { ROL_ADMINISTRADOR } from "../domain/roles";
import { explicarTransicionInvalida } from "../domain/estado-usuario";
import { lockUsuarioYAdministradoresActivos } from "../infrastructure/admin-guard";
import { loadUsuarioParaAccion, cambiarEstadoUsuario } from "../infrastructure/usuario-repository";

const suspenderUsuarioInput = z.object({
  usuarioId: uuid,
  motivo: nonEmptyString,
});

export type SuspenderUsuarioInput = z.infer<typeof suspenderUsuarioInput>;

export const suspenderUsuarioCommand = defineCommand({
  name: "usuarios.suspender",
  permiso: "usuarios.suspender",
  input: suspenderUsuarioInput,
  audit: { entidad: "usuario", accion: "SUSPENDER" },
  handler: async ({ tx, session, input }) => {
    if (esAccionSobreSiMismo(session.usuario.id, input.usuarioId)) {
      throw new DomainError("No podés suspender tu propia cuenta.");
    }

    // Lock before reading so estadoAnterior is read from a serialized snapshot.
    const { idsAdminsActivos } = await lockUsuarioYAdministradoresActivos(tx, session.tenantId, input.usuarioId);

    const actual = await loadUsuarioParaAccion(tx, session.tenantId, input.usuarioId);
    if (!actual) throw new NotFoundError("Usuario no encontrado.");

    const transicionInvalida = explicarTransicionInvalida(actual.estado, "SUSPENDIDO");
    if (transicionInvalida) {
      throw new DomainError(actual.estado === "ACTIVO" ? transicionInvalida : "Solo se puede suspender un usuario ACTIVO.");
    }

    if (actual.roles.includes(ROL_ADMINISTRADOR)) {
      if (quedariaSinAdministradores(idsAdminsActivos, input.usuarioId)) {
        throw new DomainError("Debe existir al menos un administrador activo; no se puede suspender a este usuario.");
      }
    }

    const now = new Date();
    await cambiarEstadoUsuario(tx, {
      tenantId: session.tenantId,
      usuarioId: input.usuarioId,
      estadoAnterior: actual.estado,
      estadoNuevo: "SUSPENDIDO",
      motivo: input.motivo,
      cambiadoPorId: session.usuario.id,
      now,
    });

    const sesionesRevocadas = await revokeAllSesionesForUsuarioInTx(tx, session.tenantId, input.usuarioId, now);

    return {
      output: { sesionesRevocadas },
      audit: {
        entidadId: input.usuarioId,
        motivo: input.motivo,
        valorAnterior: { estado: actual.estado },
        valorNuevo: { estado: "SUSPENDIDO" },
      },
    };
  },
});

export async function suspenderUsuario(input: SuspenderUsuarioInput): Promise<{ sesionesRevocadas: number }> {
  return suspenderUsuarioCommand.execute(input);
}
