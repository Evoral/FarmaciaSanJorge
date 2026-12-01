/** Gated on `recetas.crear` so ATENCION_PUBLICO can load the unidad picker. */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { listUnidadesParaReceta as listRepo } from "../infrastructure/formulario-queries";
import type { UnidadOpcion } from "../infrastructure/formulario-queries";

export type { UnidadOpcion };

export const listUnidadesParaRecetaQuery = defineQuery({
  name: "recetas.unidades.listar",
  permiso: "recetas.crear",
  input: z.object({}),
  handler: async ({ tx }) => listRepo(tx),
});

export async function listUnidadesParaReceta(): Promise<UnidadOpcion[]> {
  return listUnidadesParaRecetaQuery.execute({});
}
