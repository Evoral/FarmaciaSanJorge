/**
 * Tenant-scoped user options for `/auditoria` filter (excludes SISTEMA so the UI
 * never accepts arbitrary user IDs). Gated on `auditoria.ver` as a secondary lookup.
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { listUsuariosParaFiltro as listUsuariosParaFiltroRepo } from "../infrastructure/auditoria-repository";
import type { UsuarioFiltroOption } from "../infrastructure/auditoria-repository";

export const listUsuariosParaFiltroQuery = defineQuery({
  name: "auditoria.ver.usuarios-filtro",
  permiso: "auditoria.ver",
  input: z.object({}),
  handler: async ({ tx, session }): Promise<UsuarioFiltroOption[]> => {
    return listUsuariosParaFiltroRepo(tx, session.tenantId);
  },
});

export async function listUsuariosParaFiltro(): Promise<UsuarioFiltroOption[]> {
  return listUsuariosParaFiltroQuery.execute({});
}
