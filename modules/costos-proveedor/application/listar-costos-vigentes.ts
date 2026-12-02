/** Vigente costos list (openspec/specs/costos-proveedor/spec.md, "Interface", R35, R39). */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { can } from "@/shared/auth/authorize";
import { fechaIso, uuid } from "@/shared/validation";
import { fechaLimiteDesactualizado } from "../domain/presentacion";
import {
  getAlicuotaIvaPorDefecto,
  getContextoTemporal,
  getDrogasParaCosto,
  getProveedorParaCosto,
} from "../infrastructure/referencias-repository";
import { listCostosVigentes } from "../infrastructure/costos-queries";
import type { CostoProveedorListItem } from "../infrastructure/costos-queries";

export const PAGE_SIZE_COSTOS_VIGENTES = 20;

export const ORIGENES_COSTO = ["todos", "manual", "lista"] as const;
export type OrigenCostoFiltro = (typeof ORIGENES_COSTO)[number];

const listarCostosVigentesInput = z.object({
  proveedorId: uuid.optional(),
  drogaId: uuid.optional(),
  fechaDesde: fechaIso.optional(),
  fechaHasta: fechaIso.optional(),
  origen: z.enum(ORIGENES_COSTO).default("todos"),
  soloDesactualizados: z.boolean().default(false),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(PAGE_SIZE_COSTOS_VIGENTES),
});

export type ListarCostosVigentesInput = z.input<typeof listarCostosVigentesInput>;

export interface CostosVigentesResultado {
  items: CostoProveedorListItem[];
  total: number;
  totalDesactualizados: number;
  page: number;
  pageSize: number;
  jornadaActual: string;
  zonaHoraria: string;
  puedeGestionar: boolean;
  alicuotaIvaPorDefecto: string;
  drogaFiltro: { id: string; nombre: string } | null;
  proveedorFiltro: { id: string; razonSocial: string } | null;
}

export const listarCostosVigentesQuery = defineQuery({
  name: "costos-proveedor.listar-vigentes",
  permiso: "stock.valorizado.ver",
  input: listarCostosVigentesInput,
  handler: async ({ tx, session, input }): Promise<CostosVigentesResultado> => {
    const contexto = await getContextoTemporal(tx, session.tenantId);
    const lista = await listCostosVigentes(tx, session.tenantId, {
      ...input,
      origen: input.origen === "todos" ? undefined : input.origen,
      limiteDesactualizado: fechaLimiteDesactualizado(contexto.jornadaActual),
    });
    const droga = input.drogaId ? (await getDrogasParaCosto(tx, session.tenantId, [input.drogaId])).get(input.drogaId) : undefined;
    const proveedor = input.proveedorId ? await getProveedorParaCosto(tx, session.tenantId, input.proveedorId) : null;
    return {
      ...lista,
      ...contexto,
      puedeGestionar: can(session, "costos.proveedor.gestionar"),
      alicuotaIvaPorDefecto: await getAlicuotaIvaPorDefecto(tx, session.tenantId),
      drogaFiltro: droga ? { id: droga.id, nombre: droga.nombre } : null,
      proveedorFiltro: proveedor ? { id: proveedor.id, razonSocial: proveedor.razonSocial } : null,
    };
  },
});

export async function listarCostosVigentes(input: ListarCostosVigentesInput): Promise<CostosVigentesResultado> {
  return listarCostosVigentesQuery.execute(input);
}
