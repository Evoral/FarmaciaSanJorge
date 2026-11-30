import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { listUsuariosElegibles as listUsuariosElegiblesRepo } from "../infrastructure/designacion-repository";
import type { UsuarioElegible } from "../infrastructure/designacion-repository";

const listUsuariosElegiblesInput = z.object({});

export const listUsuariosElegiblesQuery = defineQuery({
  name: "dt.usuariosElegibles",
  permiso: "dt.designar",
  input: listUsuariosElegiblesInput,
  handler: async ({ tx, session }) => listUsuariosElegiblesRepo(tx, session.tenantId),
});

export async function listUsuariosElegiblesDt(): Promise<UsuarioElegible[]> {
  return listUsuariosElegiblesQuery.execute({});
}
