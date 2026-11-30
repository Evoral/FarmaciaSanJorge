/**
 * Unbounded list of all vigente drogas for pickers (cannot use paginated `listDrogas`, which caps at 100 and joins
 * stock).
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { listDrogasOpciones as listDrogasOpcionesRepo } from "../infrastructure/droga-repository";
import type { DrogaOpcion } from "../infrastructure/droga-repository";

export type { DrogaOpcion };

export const listDrogasOpcionesQuery = defineQuery({
  name: "drogas.opciones",
  permiso: "drogas.editar",
  input: z.object({}),
  handler: async ({ tx, session }) => listDrogasOpcionesRepo(tx, session.tenantId),
});

export async function listDrogasOpciones(): Promise<DrogaOpcion[]> {
  return listDrogasOpcionesQuery.execute({});
}
