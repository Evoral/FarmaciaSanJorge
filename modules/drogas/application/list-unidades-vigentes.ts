/** Reads the global `fsj.unidad_medida` catalog (non-baja rows) for the droga form's unit picker. */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { listUnidadesVigentes as listUnidadesVigentesRepo } from "../infrastructure/droga-repository";
import type { UnidadOpcion } from "../infrastructure/droga-repository";

export const listUnidadesVigentesParaDrogaQuery = defineQuery({
  name: "drogas.unidades-vigentes",
  permiso: "drogas.editar",
  input: z.object({}),
  handler: async ({ tx }) => listUnidadesVigentesRepo(tx),
});

export async function listUnidadesVigentesParaDroga(): Promise<UnidadOpcion[]> {
  return listUnidadesVigentesParaDrogaQuery.execute({});
}
