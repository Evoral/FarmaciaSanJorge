import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { motivoNoEliminable, motivoNoGestionable, ROL_SISTEMA } from "../domain/roles";
import { codigosDeRolesDelUsuario, deleteRol, findRolById, lockRol } from "../infrastructure/rol-repository";
import { snapshotDeRol } from "./rol-input";

const eliminarRolInput = z.object({ rolId: uuid });

export type EliminarRolInput = z.infer<typeof eliminarRolInput>;

export const eliminarRolCommand = defineCommand({
  name: "roles.eliminar",
  permiso: "roles.gestionar",
  input: eliminarRolInput,
  audit: { entidad: "rol", accion: TipoAccion.ELIMINAR_ROL },
  handler: async ({ tx, session, input }) => {
    if (!(await lockRol(tx, session.tenantId, input.rolId))) throw new NotFoundError("Rol no encontrado.");
    const actual = await findRolById(tx, session.tenantId, input.rolId);
    if (!actual || actual.codigo === ROL_SISTEMA) throw new NotFoundError("Rol no encontrado.");

    const noGestionable = motivoNoGestionable(actual.codigo, await codigosDeRolesDelUsuario(tx, session.tenantId, session.usuario.id));
    if (noGestionable) throw new DomainError(noGestionable);

    const noEliminable = motivoNoEliminable(actual, actual.cantidadUsuarios);
    if (noEliminable) throw new DomainError(noEliminable);

    await deleteRol(tx, session.tenantId, actual.id);

    return {
      output: { rolId: actual.id },
      audit: { entidadId: actual.id, valorAnterior: snapshotDeRol(actual) },
    };
  },
});

export async function eliminarRol(input: EliminarRolInput): Promise<{ rolId: string }> {
  return eliminarRolCommand.execute(input);
}
