/**
 * Gated on `recetas.crear` (not `config.ver`) so anyone loading recetas can read the farmacia mode
 * (openspec/specs/importacion-receta-qr/spec.md); per-equipo overrides stay in the browser.
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { getModoLectorQrFarmacia } from "../infrastructure/formulario-queries";
import type { ModoLectorQr } from "../domain/modo-lector-qr";

export const getModoLectorQrQuery = defineQuery({
  name: "recetas.modoLectorQr.ver",
  permiso: "recetas.crear",
  input: z.object({}),
  handler: async ({ tx, session }) => getModoLectorQrFarmacia(tx, session.tenantId),
});

export async function getModoLectorQr(): Promise<ModoLectorQr> {
  return getModoLectorQrQuery.execute({});
}
