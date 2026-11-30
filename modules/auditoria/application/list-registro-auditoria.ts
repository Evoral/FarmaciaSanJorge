/**
 * Read-only tenant audit log (`auditoria.ver`: ADMINISTRADOR and DIRECTOR_TECNICO).
 * Uses keyset pagination over `(ocurrido_en, id)`, never offset.
 */
import { z } from "zod";
import { defineQuery, TipoAccion } from "@/shared/usecase";
import { fechaIso, uuid } from "@/shared/validation";
import { decodeCursor } from "../domain/cursor";
import { rangoDeJornadas } from "@/shared/time/jornada";
import { getZonaHorariaTenant, listRegistroAuditoria as listRegistroAuditoriaRepo } from "../infrastructure/auditoria-repository";
import type { AuditoriaListResult } from "../infrastructure/auditoria-repository";

/** Tenant time zone so dates format in pharmacy time, not server UTC. */
export type ListRegistroAuditoriaResult = AuditoriaListResult & { zonaHoraria: string };

const listRegistroAuditoriaInput = z
  .object({
    entidad: z.string().trim().min(1).max(100).optional(),
    entidadId: uuid.optional(),
    usuarioId: uuid.optional(),
    accion: z.nativeEnum(TipoAccion).optional(),
    /** Calendar days (YYYY-MM-DD) in the tenant's time zone, both inclusive. */
    desde: fechaIso.optional(),
    hasta: fechaIso.optional(),
    cursor: z.string().min(1).optional(),
    pageSize: z.number().int().min(1).max(100).default(50),
  })
  .refine((value) => !value.desde || !value.hasta || value.desde <= value.hasta, {
    message: "La fecha desde no puede ser posterior a la fecha hasta.",
    path: ["desde"],
  });

export type ListRegistroAuditoriaInput = z.infer<typeof listRegistroAuditoriaInput>;
export type ListRegistroAuditoriaWireInput = z.input<typeof listRegistroAuditoriaInput>;

export const listRegistroAuditoriaQuery = defineQuery({
  name: "auditoria.ver",
  permiso: "auditoria.ver",
  input: listRegistroAuditoriaInput,
  handler: async ({ tx, session, input }): Promise<ListRegistroAuditoriaResult> => {
    const zonaHoraria = await getZonaHorariaTenant(tx, session.tenantId);
    const rango = rangoDeJornadas(input.desde, input.hasta, zonaHoraria);
    const result = await listRegistroAuditoriaRepo(tx, {
      tenantId: session.tenantId,
      entidad: input.entidad,
      entidadId: input.entidadId,
      usuarioId: input.usuarioId,
      accion: input.accion,
      desde: rango.desde,
      hastaExclusivo: rango.hastaExclusivo,
      cursor: input.cursor ? decodeCursor(input.cursor) : undefined,
      pageSize: input.pageSize,
    });
    return { ...result, zonaHoraria };
  },
});

export async function listRegistroAuditoria(input: ListRegistroAuditoriaWireInput): Promise<ListRegistroAuditoriaResult> {
  return listRegistroAuditoriaQuery.execute(input);
}
