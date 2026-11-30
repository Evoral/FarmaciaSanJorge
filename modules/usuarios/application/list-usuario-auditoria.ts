import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { uuid } from "@/shared/validation";
import type { TipoAccion } from "@/generated/prisma/enums";
import { SELECT_ROL_ADMINISTRADOR, esAdministradorDe } from "@/shared/db/usuario-administrador";

const listUsuarioAuditoriaInput = z.object({
  usuarioId: uuid,
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});

export type ListUsuarioAuditoriaInput = z.infer<typeof listUsuarioAuditoriaInput>;

export interface AuditoriaUsuarioRow {
  id: string;
  accion: TipoAccion;
  valorAnterior: unknown;
  valorNuevo: unknown;
  motivo: string | null;
  ocurridoEn: Date;
  usuario: { id: string; nombre: string; apellido: string; esAdministrador: boolean };
}

export interface ListUsuarioAuditoriaResult {
  items: AuditoriaUsuarioRow[];
  total: number;
  page: number;
  pageSize: number;
  /** Tenant time zone so dates format in pharmacy time rather than server UTC. */
  zonaHoraria: string;
}

export const listUsuarioAuditoriaQuery = defineQuery({
  name: "usuarios.auditoria.ver",
  permiso: "usuarios.auditoria.ver",
  input: listUsuarioAuditoriaInput,
  handler: async ({ tx, session, input }): Promise<ListUsuarioAuditoriaResult> => {
    const where = { entidad: "usuario", entidadId: input.usuarioId } as const;
    const skip = (input.page - 1) * input.pageSize;

    const total = await tx.registroAuditoria.count({ where });
    const rows = await tx.registroAuditoria.findMany({
      where,
      orderBy: { ocurridoEn: "desc" },
      skip,
      take: input.pageSize,
      select: {
        id: true,
        accion: true,
        valorAnterior: true,
        valorNuevo: true,
        motivo: true,
        ocurridoEn: true,
        usuario: { select: { id: true, nombre: true, apellido: true, ...SELECT_ROL_ADMINISTRADOR } },
      },
    });

    const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: session.tenantId }, select: { zonaHoraria: true } });

    const items = rows.map(({ usuario, ...row }) => ({
      ...row,
      usuario: { id: usuario.id, nombre: usuario.nombre, apellido: usuario.apellido, esAdministrador: esAdministradorDe(usuario) },
    }));

    return { items, total, page: input.page, pageSize: input.pageSize, zonaHoraria: tenant.zonaHoraria };
  },
});

export async function listUsuarioAuditoria(input: ListUsuarioAuditoriaInput): Promise<ListUsuarioAuditoriaResult> {
  return listUsuarioAuditoriaQuery.execute(input);
}
