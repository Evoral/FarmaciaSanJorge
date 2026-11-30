/** Returns `null` for unknown IDs and the hidden technical user alike so callers never distinguish them. */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { uuid } from "@/shared/validation";
import { getUsuarioDetalle } from "../infrastructure/usuario-repository";
import type { UsuarioDetalle } from "../infrastructure/usuario-repository";

const getUsuarioInput = z.object({ id: uuid });

export const getUsuarioQuery = defineQuery({
  name: "usuarios.ver",
  permiso: "usuarios.ver",
  input: getUsuarioInput,
  handler: async ({ tx, session, input }) => getUsuarioDetalle(tx, session.tenantId, input.id),
});

export async function getUsuario(id: string): Promise<UsuarioDetalle | null> {
  return getUsuarioQuery.execute({ id });
}
