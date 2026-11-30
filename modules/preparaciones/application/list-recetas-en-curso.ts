/**
 * Lists taken recetas with unconfirmed ítems ("En curso"), oldest toma first.
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { fechaIso } from "@/shared/validation";
import { filtroReceta, filtroRecetaInput } from "./filtro-receta-input";
import { listRecetasEnCurso as listRecetasEnCursoRepo } from "../infrastructure/preparacion-repository";
import type { RecetaEnCursoFila } from "../infrastructure/preparacion-repository";

export type { RecetaEnCursoFila };

const listRecetasEnCursoInput = z.object({
  numeroInterno: z.string().trim().regex(/^\d{1,18}$/, "Debe ser un número de receta.").optional(),
  desde: fechaIso.optional(),
  hasta: fechaIso.optional(),
  ...filtroRecetaInput,
  page: z.number().int().positive().default(1),
  pageSize: z.number().int().positive().max(100).default(20),
});

export type ListRecetasEnCursoInput = z.input<typeof listRecetasEnCursoInput>;

export interface ListRecetasEnCursoOutput {
  items: RecetaEnCursoFila[];
  total: number;
  page: number;
  pageSize: number;
  zonaHoraria: string;
}

export const listRecetasEnCursoQuery = defineQuery({
  name: "preparaciones.listarEnCurso",
  permiso: "preparaciones.iniciar",
  input: listRecetasEnCursoInput,
  handler: async ({ tx, session, input }): Promise<ListRecetasEnCursoOutput> => {
    const { items, total, zonaHoraria } = await listRecetasEnCursoRepo(tx, {
      tenantId: session.tenantId,
      numeroInterno: input.numeroInterno,
      desde: input.desde,
      hasta: input.hasta,
      ...filtroReceta(input),
      page: input.page,
      pageSize: input.pageSize,
    });
    return { items, total, page: input.page, pageSize: input.pageSize, zonaHoraria };
  },
});

export async function listRecetasEnCurso(input: ListRecetasEnCursoInput = {}): Promise<ListRecetasEnCursoOutput> {
  return listRecetasEnCursoQuery.execute(input);
}
