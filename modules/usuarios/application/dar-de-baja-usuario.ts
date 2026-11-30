import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { uuid, nonEmptyString } from "@/shared/validation";
import { revokeAllSesionesForUsuarioInTx } from "@/modules/auth/application/revoke-session";
import { esAccionSobreSiMismo, quedariaSinAdministradores } from "../domain/reglas-admin";
import { ROL_ADMINISTRADOR } from "../domain/roles";
import { lockUsuarioYAdministradoresActivos } from "../infrastructure/admin-guard";
import { loadUsuarioParaAccion, cambiarEstadoUsuario } from "../infrastructure/usuario-repository";

const darDeBajaUsuarioInput = z.object({
  usuarioId: uuid,
  motivo: nonEmptyString,
});

export type DarDeBajaUsuarioInput = z.infer<typeof darDeBajaUsuarioInput>;

export const darDeBajaUsuarioCommand = defineCommand({
  name: "usuarios.baja",
  permiso: "usuarios.baja",
  input: darDeBajaUsuarioInput,
  audit: { entidad: "usuario", accion: "BAJA" },
  handler: async ({ tx, session, input }) => {
    if (esAccionSobreSiMismo(session.usuario.id, input.usuarioId)) {
      throw new DomainError("No podés dar de baja tu propia cuenta.");
    }

    // Lock before reading so estadoAnterior is read from a serialized, committed snapshot.
    const { idsAdminsActivos } = await lockUsuarioYAdministradoresActivos(tx, session.tenantId, input.usuarioId);

    const actual = await loadUsuarioParaAccion(tx, session.tenantId, input.usuarioId);
    if (!actual) throw new NotFoundError("Usuario no encontrado.");

    if (actual.estado === "BAJA") {
      throw new DomainError("El usuario ya está dado de baja.");
    }

    if (actual.roles.includes(ROL_ADMINISTRADOR) && actual.estado === "ACTIVO") {
      if (quedariaSinAdministradores(idsAdminsActivos, input.usuarioId)) {
        throw new DomainError("Debe existir al menos un administrador activo; no se puede dar de baja a este usuario.");
      }
    }

    const now = new Date();
    await cambiarEstadoUsuario(tx, {
      tenantId: session.tenantId,
      usuarioId: input.usuarioId,
      estadoAnterior: actual.estado,
      estadoNuevo: "BAJA",
      motivo: input.motivo,
      cambiadoPorId: session.usuario.id,
      now,
      bajaColumns: { fechaBaja: now, motivoBaja: input.motivo },
    });

    const sesionesRevocadas = await revokeAllSesionesForUsuarioInTx(tx, session.tenantId, input.usuarioId, now);

    return {
      output: { sesionesRevocadas },
      audit: {
        entidadId: input.usuarioId,
        motivo: input.motivo,
        valorAnterior: { estado: actual.estado },
        valorNuevo: { estado: "BAJA" },
      },
    };
  },
});

export async function darDeBajaUsuario(input: DarDeBajaUsuarioInput): Promise<{ sesionesRevocadas: number }> {
  return darDeBajaUsuarioCommand.execute(input);
}
