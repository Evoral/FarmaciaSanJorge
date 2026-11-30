/** Only SUSPENDIDO -> ACTIVO (narrower than DB trigger; PENDIENTE_ACTIVACION -> ACTIVO happens via `restablecerCredencial`). */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { uuid, nonEmptyString } from "@/shared/validation";
import { lockUsuarioYAdministradoresActivos } from "../infrastructure/admin-guard";
import { loadUsuarioParaAccion, cambiarEstadoUsuario } from "../infrastructure/usuario-repository";

const reactivarUsuarioInput = z.object({
  usuarioId: uuid,
  motivo: nonEmptyString,
});

export type ReactivarUsuarioInput = z.infer<typeof reactivarUsuarioInput>;

export const reactivarUsuarioCommand = defineCommand({
  name: "usuarios.reactivar",
  permiso: "usuarios.reactivar",
  input: reactivarUsuarioInput,
  audit: { entidad: "usuario", accion: "REACTIVAR" },
  handler: async ({ tx, session, input }) => {
    // Lock before reading so estadoAnterior is read from a serialized snapshot in the shared lock order.
    await lockUsuarioYAdministradoresActivos(tx, session.tenantId, input.usuarioId);

    const actual = await loadUsuarioParaAccion(tx, session.tenantId, input.usuarioId);
    if (!actual) throw new NotFoundError("Usuario no encontrado.");

    if (actual.estado === "BAJA") {
      throw new DomainError("El usuario está dado de baja. La baja es definitiva y no admite reactivación.");
    }
    if (actual.estado !== "SUSPENDIDO") {
      throw new DomainError("Solo se puede reactivar un usuario SUSPENDIDO.");
    }

    const now = new Date();
    await cambiarEstadoUsuario(tx, {
      tenantId: session.tenantId,
      usuarioId: input.usuarioId,
      estadoAnterior: actual.estado,
      estadoNuevo: "ACTIVO",
      motivo: input.motivo,
      cambiadoPorId: session.usuario.id,
      now,
    });

    return {
      output: { id: input.usuarioId },
      audit: {
        entidadId: input.usuarioId,
        motivo: input.motivo,
        valorAnterior: { estado: actual.estado },
        valorNuevo: { estado: "ACTIVO" },
      },
    };
  },
});

export async function reactivarUsuario(input: ReactivarUsuarioInput): Promise<{ id: string }> {
  return reactivarUsuarioCommand.execute(input);
}
