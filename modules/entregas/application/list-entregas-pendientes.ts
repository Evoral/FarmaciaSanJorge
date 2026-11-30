/** `listEntregasPendientes`: lists PREPARADA and ENVIADA_PEND_FIRMA recetas; RETIRO_VENCIDO only when filtered (openspec/specs/retiro-vencido/spec.md). */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { fechaIso } from "@/shared/validation";
import { can } from "@/shared/auth/authorize";
import { ESTADOS_FILTRO_ENTREGAS } from "../domain/entrega";
import { listEntregasPendientes as listRepo } from "../infrastructure/entrega-repository";
import type { EntregaPendienteItem } from "../infrastructure/entrega-repository";

export type { EntregaPendienteItem };

const listEntregasPendientesInput = z.object({
  search: z.string().trim().max(200).optional(),
  estado: z.enum(ESTADOS_FILTRO_ENTREGAS).optional(),
  numeroInterno: z.string().trim().max(20).optional(),
  ingresoDesde: fechaIso.optional(),
  ingresoHasta: fechaIso.optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});

export type ListEntregasPendientesInput = z.infer<typeof listEntregasPendientesInput>;

export interface ListEntregasPendientesResult {
  items: EntregaPendienteItem[];
  total: number;
  page: number;
  pageSize: number;
}

export const listEntregasPendientesQuery = defineQuery({
  name: "entregas.pendientes.listar",
  permiso: "entregas.registrar",
  input: listEntregasPendientesInput,
  handler: async ({ tx, session, input }): Promise<ListEntregasPendientesResult> => {
    const { items, total } = await listRepo(tx, { tenantId: session.tenantId, search: input.search, estado: input.estado, numeroInterno: input.numeroInterno, ingresoDesde: input.ingresoDesde, ingresoHasta: input.ingresoHasta, page: input.page, pageSize: input.pageSize, conPrecio: can(session, "cotizaciones.ver") });
    return { items, total, page: input.page, pageSize: input.pageSize };
  },
});

export async function listEntregasPendientes(input: ListEntregasPendientesInput): Promise<ListEntregasPendientesResult> {
  return listEntregasPendientesQuery.execute(input);
}
