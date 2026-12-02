/** openspec/specs/historial-partidas/spec.md */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { fechaIso, uuid } from "@/shared/validation";
import { parseBusquedaFactura } from "../domain/busqueda-factura";
import { listPartidasHistorial } from "../infrastructure/partidas-queries";
import type { ListPartidasHistorialResult } from "../infrastructure/partidas-queries";
import { getDiasAlertaVencimiento, jornadaActualTenant } from "../infrastructure/referencias-repository";
import { getStockDeDroga } from "../infrastructure/stock-queries";
import type { StockDeDroga } from "../infrastructure/stock-queries";
import { tiposElaboracionDePartidas } from "../infrastructure/elaboracion-lote-repository";
import type { TipoElaboracion } from "@/generated/prisma/enums";

const listPartidasInput = z
  .object({
    drogaId: uuid.optional(),
    proveedorId: uuid.optional(),
    lote: z.string().trim().max(100).optional(),
    factura: z.string().trim().max(40).optional(),
    desde: fechaIso.optional(),
    hasta: fechaIso.optional(),
    soloConSaldo: z.boolean().optional(),
    soloVencidas: z.boolean().optional(),
    soloElaboradas: z.boolean().optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
  })
  .refine((input) => !input.desde || !input.hasta || input.desde <= input.hasta, {
    message: "La fecha \"Desde\" no puede ser posterior a la fecha \"Hasta\".",
    path: ["desde"],
  });

export type ListPartidasInput = z.input<typeof listPartidasInput>;

export interface ListPartidasResultado extends ListPartidasHistorialResult {
  tiposElaboracion: Record<string, TipoElaboracion>;
  jornadaActual: string;
  diasAlertaVencimiento: number;
  stockDroga: StockDeDroga | null;
}

export const listPartidasQuery = defineQuery({
  name: "stock.partidas.historial",
  permiso: "stock.ver",
  input: listPartidasInput,
  handler: async ({ tx, session, input }): Promise<ListPartidasResultado> => {
    const result = await listPartidasHistorial(tx, {
      tenantId: session.tenantId,
      drogaId: input.drogaId,
      proveedorId: input.proveedorId,
      lote: input.lote || undefined,
      factura: input.factura ? (parseBusquedaFactura(input.factura) ?? undefined) : undefined,
      desde: input.desde,
      hasta: input.hasta,
      soloConSaldo: input.soloConSaldo,
      soloVencidas: input.soloVencidas,
      soloElaboradas: input.soloElaboradas,
      page: input.page,
      pageSize: input.pageSize,
    });
    return {
      ...result,
      tiposElaboracion: Object.fromEntries(await tiposElaboracionDePartidas(tx, session.tenantId, result.items.map((p) => p.id))),
      jornadaActual: await jornadaActualTenant(tx, session.tenantId),
      diasAlertaVencimiento: await getDiasAlertaVencimiento(tx, session.tenantId),
      stockDroga: input.drogaId ? await getStockDeDroga(tx, session.tenantId, input.drogaId) : null,
    };
  },
});

export async function listPartidas(input: ListPartidasInput): Promise<ListPartidasResultado> {
  return listPartidasQuery.execute(input);
}
