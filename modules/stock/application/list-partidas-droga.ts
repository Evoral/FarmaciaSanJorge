/** openspec/specs/reanalisis-partida/spec.md */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { uuid } from "@/shared/validation";
import { listPartidasDeDroga } from "../infrastructure/partidas-queries";
import type { ListPartidasDrogaResult } from "../infrastructure/partidas-queries";
import { getDiasAlertaVencimiento, jornadaActualTenant } from "../infrastructure/referencias-repository";

const listPartidasDrogaInput = z.object({
  drogaId: uuid,
  soloConSaldo: z.boolean().optional(),
  soloVencidas: z.boolean().optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});

export type ListPartidasDrogaInput = z.infer<typeof listPartidasDrogaInput>;

export interface ListPartidasDrogaResultado extends ListPartidasDrogaResult {
  jornadaActual: string;
  diasAlertaVencimiento: number;
}

export const listPartidasDrogaQuery = defineQuery({
  name: "stock.partidas.listar",
  permiso: "stock.ver",
  input: listPartidasDrogaInput,
  handler: async ({ tx, session, input }): Promise<ListPartidasDrogaResultado> => {
    const result = await listPartidasDeDroga(tx, {
      tenantId: session.tenantId,
      drogaId: input.drogaId,
      soloConSaldo: input.soloConSaldo,
      soloVencidas: input.soloVencidas,
      page: input.page,
      pageSize: input.pageSize,
    });
    return {
      ...result,
      jornadaActual: await jornadaActualTenant(tx, session.tenantId),
      diasAlertaVencimiento: await getDiasAlertaVencimiento(tx, session.tenantId),
    };
  },
});

export async function listPartidasDroga(input: ListPartidasDrogaInput): Promise<ListPartidasDrogaResultado> {
  return listPartidasDrogaQuery.execute(input);
}
