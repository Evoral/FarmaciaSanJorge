/**
 * Lists untaken recetas needing preparación ("Pendientes"), oldest first, with batched items/componentes.
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { fechaIso } from "@/shared/validation";
import { filtroReceta, filtroRecetaInput } from "./filtro-receta-input";
import {
  listComponentesDePendientes,
  listItemsPendientesDeRecetas,
  listRecetasPendientes as listRecetasPendientesRepo,
} from "../infrastructure/preparacion-repository";
import type { ComponenteDePendiente, ItemPendienteFila, RecetaPendienteFila } from "../infrastructure/preparacion-repository";

export type { ComponenteDePendiente };

export interface ItemPendiente extends ItemPendienteFila {
  componentes: ComponenteDePendiente[];
}

export interface RecetaPendienteItem extends RecetaPendienteFila {
  items: ItemPendiente[];
}

const listRecetasPendientesInput = z.object({
  numeroInterno: z.string().trim().regex(/^\d{1,18}$/, "Debe ser un número de receta.").optional(),
  desde: fechaIso.optional(),
  hasta: fechaIso.optional(),
  ...filtroRecetaInput,
  page: z.number().int().positive().default(1),
  pageSize: z.number().int().positive().max(100).default(20),
});

export type ListRecetasPendientesInput = z.input<typeof listRecetasPendientesInput>;

export interface ListRecetasPendientesOutput {
  items: RecetaPendienteItem[];
  total: number;
  page: number;
  pageSize: number;
  zonaHoraria: string;
}

export const listRecetasPendientesQuery = defineQuery({
  name: "preparaciones.listarPendientes",
  permiso: "preparaciones.iniciar",
  input: listRecetasPendientesInput,
  handler: async ({ tx, session, input }): Promise<ListRecetasPendientesOutput> => {
    const { items: recetas, total, zonaHoraria } = await listRecetasPendientesRepo(tx, {
      tenantId: session.tenantId,
      numeroInterno: input.numeroInterno,
      desde: input.desde,
      hasta: input.hasta,
      ...filtroReceta(input),
      page: input.page,
      pageSize: input.pageSize,
    });
    const itemsPorReceta = await listItemsPendientesDeRecetas(
      tx,
      session.tenantId,
      recetas.map((r) => r.recetaId),
    );
    const componentes = await listComponentesDePendientes(
      tx,
      session.tenantId,
      [...itemsPorReceta.values()].flat().map((item) => item.itemRecetaId),
    );
    return {
      items: recetas.map((receta) => ({
        ...receta,
        items: (itemsPorReceta.get(receta.recetaId) ?? []).map((item) => ({ ...item, componentes: componentes.get(item.itemRecetaId) ?? [] })),
      })),
      total,
      page: input.page,
      pageSize: input.pageSize,
      zonaHoraria,
    };
  },
});

export async function listRecetasPendientes(input: ListRecetasPendientesInput = {}): Promise<ListRecetasPendientesOutput> {
  return listRecetasPendientesQuery.execute(input);
}
