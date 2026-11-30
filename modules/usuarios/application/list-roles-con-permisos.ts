import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { proteccionDeRol, ROLES_VEDADOS_A_SECTOR, type ProteccionRol } from "../domain/roles";
import { listRolesDelTenant, type RolDetalle } from "../infrastructure/rol-repository";

export interface RolConPermisos extends RolDetalle {
  proteccion: ProteccionRol;
  soloPersonal: boolean;
}

export const listRolesConPermisosQuery = defineQuery({
  name: "roles.ver",
  permiso: "roles.ver",
  input: z.object({}),
  handler: async ({ tx, session }): Promise<RolConPermisos[]> => {
    const roles = await listRolesDelTenant(tx, session.tenantId);
    return roles.map((rol) => ({ ...rol, proteccion: proteccionDeRol(rol), soloPersonal: ROLES_VEDADOS_A_SECTOR.includes(rol.codigo) }));
  },
});

export async function listRolesConPermisos(): Promise<RolConPermisos[]> {
  return listRolesConPermisosQuery.execute({});
}
