/** Uses `drogas.editar` for reads because the role matrix has no separate `drogas.ver` permission. */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { CLASES_DROGA } from "../domain/droga";
import { listDrogas as listDrogasRepo } from "../infrastructure/droga-repository";
import type { ListDrogasResult } from "../infrastructure/droga-repository";

const listDrogasInput = z.object({
  search: z.string().trim().optional(),
  soloControladas: z.boolean().optional(),
  clase: z.enum(CLASES_DROGA).optional(),
  bajoMinimo: z.boolean().optional(),
  soloVigentes: z.boolean().optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});

export type ListDrogasInput = z.infer<typeof listDrogasInput>;

export const listDrogasQuery = defineQuery({
  name: "drogas.listar",
  permiso: "drogas.editar",
  input: listDrogasInput,
  handler: async ({ tx, session, input }) => {
    return listDrogasRepo(tx, {
      tenantId: session.tenantId,
      search: input.search,
      soloControladas: input.soloControladas,
      clase: input.clase,
      bajoMinimo: input.bajoMinimo,
      soloVigentes: input.soloVigentes,
      page: input.page,
      pageSize: input.pageSize,
    });
  },
});

export async function listDrogas(input: ListDrogasInput): Promise<ListDrogasResult> {
  return listDrogasQuery.execute(input);
}
