import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { listRolesAsignables as listRolesAsignablesRepo, type RolOpcion } from "../infrastructure/rol-repository";

export type { RolOpcion };

export const listRolesAsignablesQuery = defineQuery({
  name: "usuarios.rolesAsignables",
  permiso: "usuarios.listar",
  input: z.object({}),
  handler: async ({ tx, session }) => listRolesAsignablesRepo(tx, session.tenantId),
});

export async function listRolesAsignables(): Promise<RolOpcion[]> {
  return listRolesAsignablesQuery.execute({});
}
