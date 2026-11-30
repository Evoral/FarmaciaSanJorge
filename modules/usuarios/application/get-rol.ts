/** Returns `null` for unknown IDs and the internal `SISTEMA` role alike so callers never distinguish them. */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { uuid } from "@/shared/validation";
import type { Permiso } from "@/modules/auth/domain/permisos";
import { proteccionDeRol, ROL_SISTEMA, ROLES_VEDADOS_A_SECTOR, type PermisoCatalogo } from "../domain/roles";
import { findRolById, listCatalogoPermisos } from "../infrastructure/rol-repository";
import type { RolConPermisos } from "./list-roles-con-permisos";
import { otorgablesDelActor } from "./roles-asignables";

export interface GetRolResult {
  rol: RolConPermisos;
  catalogo: PermisoCatalogo[];
  rolesDelActor: string[];
  otorgables: Permiso[];
}

export const getRolQuery = defineQuery({
  name: "roles.detalle",
  permiso: "roles.ver",
  input: z.object({ id: uuid }),
  handler: async ({ tx, session, input }): Promise<GetRolResult | null> => {
    const rol = await findRolById(tx, session.tenantId, input.id);
    if (!rol || rol.codigo === ROL_SISTEMA) return null;
    const catalogo = await listCatalogoPermisos(tx);
    const { rolesDelActor, otorgables } = await otorgablesDelActor(tx, session);
    return { rol: { ...rol, proteccion: proteccionDeRol(rol), soloPersonal: ROLES_VEDADOS_A_SECTOR.includes(rol.codigo) }, catalogo, rolesDelActor, otorgables: [...otorgables].sort() };
  },
});

export async function getRol(id: string): Promise<GetRolResult | null> {
  return getRolQuery.execute({ id });
}
