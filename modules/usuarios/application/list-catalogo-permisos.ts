import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import type { Permiso } from "@/modules/auth/domain/permisos";
import type { PermisoCatalogo } from "../domain/roles";
import { listCatalogoPermisos as listCatalogoPermisosRepo } from "../infrastructure/rol-repository";
import { otorgablesDelActor } from "./roles-asignables";

export interface CatalogoParaEditor {
  catalogo: PermisoCatalogo[];
  otorgables: Permiso[];
}

export const listCatalogoPermisosQuery = defineQuery({
  name: "roles.catalogoPermisos",
  permiso: "roles.gestionar",
  input: z.object({}),
  handler: async ({ tx, session }): Promise<CatalogoParaEditor> => {
    const catalogo = await listCatalogoPermisosRepo(tx);
    const { otorgables } = await otorgablesDelActor(tx, session);
    return { catalogo, otorgables: [...otorgables].sort() };
  },
});

export async function listCatalogoPermisos(): Promise<CatalogoParaEditor> {
  return listCatalogoPermisosQuery.execute({});
}
