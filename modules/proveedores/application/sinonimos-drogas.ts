/**
 * Vigente droga synonyms for client-side picker filtering (openspec/specs/sinonimos-droga/spec.md),
 * gated under the screen's own permiso as non-sensitive catalog data.
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { readSinonimosDrogas } from "../infrastructure/sinonimos-drogas-repository";

export type SinonimosPorDroga = Record<string, string[]>;

export const sinonimosDrogasTrayectoriaQuery = defineQuery({
  name: "proveedores.trayectoria.sinonimos",
  permiso: "proveedores.gestionar",
  input: z.object({}),
  handler: async ({ tx, session }): Promise<SinonimosPorDroga> => readSinonimosDrogas(tx, session.tenantId),
});

export async function listSinonimosDrogasTrayectoria(): Promise<SinonimosPorDroga> {
  return sinonimosDrogasTrayectoriaQuery.execute({});
}
