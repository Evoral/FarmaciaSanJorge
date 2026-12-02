/** Imported price lists query (openspec/specs/costos-proveedor/spec.md, "Interface" 3, R35, R39). */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { fechaIso, uuid } from "@/shared/validation";
import { getContextoTemporal, getProveedorParaCosto } from "../infrastructure/referencias-repository";
import { listListasPrecio } from "../infrastructure/listas-queries";
import type { ListaPrecioListItem } from "../infrastructure/listas-queries";

export const PAGE_SIZE_LISTAS_PRECIO = 20;

const listarListasPrecioInput = z.object({
  proveedorId: uuid.optional(),
  fechaDesde: fechaIso.optional(),
  fechaHasta: fechaIso.optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(PAGE_SIZE_LISTAS_PRECIO),
});

export type ListarListasPrecioInput = z.input<typeof listarListasPrecioInput>;

export interface ListasPrecioResultado {
  items: ListaPrecioListItem[];
  total: number;
  page: number;
  pageSize: number;
  zonaHoraria: string;
  proveedorFiltro: { id: string; razonSocial: string } | null;
}

export const listarListasPrecioQuery = defineQuery({
  name: "costos-proveedor.listar-listas",
  permiso: "stock.valorizado.ver",
  input: listarListasPrecioInput,
  handler: async ({ tx, session, input }): Promise<ListasPrecioResultado> => {
    const { zonaHoraria } = await getContextoTemporal(tx, session.tenantId);
    const lista = await listListasPrecio(tx, session.tenantId, input);
    const proveedor = input.proveedorId ? await getProveedorParaCosto(tx, session.tenantId, input.proveedorId) : null;
    return { ...lista, zonaHoraria, proveedorFiltro: proveedor ? { id: proveedor.id, razonSocial: proveedor.razonSocial } : null };
  },
});

export async function listarListasPrecio(input: ListarListasPrecioInput): Promise<ListasPrecioResultado> {
  return listarListasPrecioQuery.execute(input);
}
