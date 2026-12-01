/** Gated on `recetas.crear` (not `drogas.editar`) so ATENCION_PUBLICO can load the picker. */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { listDrogasParaReceta as listRepo } from "../infrastructure/formulario-queries";
import type { DrogaOpcion } from "../infrastructure/formulario-queries";

export type { DrogaOpcion };

const input = z.object({ search: z.string().trim().optional() });

export const listDrogasParaRecetaQuery = defineQuery({
  name: "recetas.drogas.listar",
  permiso: "recetas.crear",
  input,
  handler: async ({ tx, session, input: parsed }) => listRepo(tx, session.tenantId, parsed.search),
});

export async function listDrogasParaReceta(search?: string): Promise<DrogaOpcion[]> {
  return listDrogasParaRecetaQuery.execute({ search });
}
