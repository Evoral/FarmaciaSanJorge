import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { codigoRolAsignableSchema } from "../domain/roles";
import { listUsuarios as listUsuariosRepo } from "../infrastructure/usuario-repository";
import type { ListUsuariosResult } from "../infrastructure/usuario-repository";

const ESTADOS = ["PENDIENTE_ACTIVACION", "ACTIVO", "SUSPENDIDO", "BAJA"] as const;

const listUsuariosInput = z.object({
  search: z.string().trim().max(200).optional(),
  estado: z.enum(ESTADOS).optional(),
  rolCodigo: codigoRolAsignableSchema.optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});

export type ListUsuariosInput = z.infer<typeof listUsuariosInput>;

export const listUsuariosQuery = defineQuery({
  name: "usuarios.listar",
  permiso: "usuarios.listar",
  input: listUsuariosInput,
  handler: async ({ tx, session, input }) => {
    const result = await listUsuariosRepo(tx, {
      tenantId: session.tenantId,
      search: input.search,
      estado: input.estado,
      rolCodigo: input.rolCodigo,
      page: input.page,
      pageSize: input.pageSize,
    });
    const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: session.tenantId }, select: { zonaHoraria: true } });
    return { ...result, zonaHoraria: tenant.zonaHoraria };
  },
});

/** `zonaHoraria`: tenant time zone so `ultimoAcceso` formats in pharmacy time, not server UTC. */
export async function listUsuarios(input: ListUsuariosInput): Promise<ListUsuariosResult & { zonaHoraria: string }> {
  return listUsuariosQuery.execute(input);
}
