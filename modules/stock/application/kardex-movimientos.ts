import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { fechaIso, uuid } from "@/shared/validation";
import { kardexMovimientos as kardexMovimientosRepo } from "../infrastructure/kardex-queries";
import type { KardexResult } from "../infrastructure/kardex-queries";
import { getZonaHorariaTenant } from "../infrastructure/referencias-repository";

const TIPOS_MOVIMIENTO = [
  "INGRESO_COMPRA",
  "INGRESO_INICIAL",
  "INGRESO_ELABORACION",
  "EGRESO_PREPARACION",
  "EGRESO_ELABORACION",
  "AJUSTE",
  "CORRECCION_INICIAL_SUMA",
  "CORRECCION_INICIAL_RESTA",
] as const;

const kardexMovimientosInput = z.object({
  partidaId: uuid.optional(),
  drogaId: uuid.optional(),
  tipo: z.enum(TIPOS_MOVIMIENTO).optional(),
  desde: fechaIso.optional(),
  hasta: fechaIso.optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});

export type KardexMovimientosInput = z.infer<typeof kardexMovimientosInput>;
export type KardexMovimientosResult = KardexResult & { zonaHoraria: string };

export const kardexMovimientosQuery = defineQuery({
  name: "stock.kardex.listar",
  permiso: "stock.ver",
  input: kardexMovimientosInput,
  handler: async ({ tx, session, input }) => ({
    ...(await kardexMovimientosRepo(tx, {
      tenantId: session.tenantId,
      partidaId: input.partidaId,
      drogaId: input.drogaId,
      tipo: input.tipo,
      desde: input.desde,
      hasta: input.hasta,
      page: input.page,
      pageSize: input.pageSize,
    })),
    zonaHoraria: await getZonaHorariaTenant(tx, session.tenantId),
  }),
});

export async function kardexMovimientos(input: KardexMovimientosInput): Promise<KardexMovimientosResult> {
  return kardexMovimientosQuery.execute(input);
}
