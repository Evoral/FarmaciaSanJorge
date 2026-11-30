/**
 * Read-only droga "Historial" (openspec/specs/historial-droga/spec.md). Health-adjacent data (Ley 25.326): nothing
 * here is ever logged, and `pacientes.gestionar` / `stock.ver` are checked via `can()` so unpermitted data is not
 * queried. Gated on `recetas.crear` (the broadest recetas permission).
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { can } from "@/shared/auth/authorize";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { uuid } from "@/shared/validation";
import { PAGE_MAX_HISTORIAL_DROGA, PAGE_SIZE_HISTORIAL_DROGA, PARTIDAS_FILTRO_MAX, armarHistorialDroga } from "../domain/historial";
import type { AccesoHistorialDroga, HistorialDroga } from "../domain/historial";
import { getHistorialDrogaCruda } from "../infrastructure/historial-repository";

export type { HistorialDroga };

const getHistorialDrogaInput = z.object({
  drogaId: uuid,
  page: z.number().int().min(1).max(PAGE_MAX_HISTORIAL_DROGA).default(1),
  /** Partida filter (OR); unknown ids are ignored by the repository. */
  partidaIds: z.array(uuid).max(PARTIDAS_FILTRO_MAX).default([]),
});

export type GetHistorialDrogaInput = z.input<typeof getHistorialDrogaInput>;

export function accesoHistorialDroga(session: AuthenticatedSession): AccesoHistorialDroga {
  return {
    pacientes: can(session, "pacientes.gestionar"),
    stock: can(session, "stock.ver"),
  };
}

/** Shared gate for both the tab and the page so the UI never links to a route that would audit a denial. */
export function puedeVerHistorialDroga(session: AuthenticatedSession): boolean {
  return can(session, "recetas.crear");
}

export const getHistorialDrogaQuery = defineQuery({
  name: "drogas.historial",
  permiso: "recetas.crear",
  input: getHistorialDrogaInput,
  handler: async ({ tx, session, input }): Promise<HistorialDroga | null> => {
    const acceso = accesoHistorialDroga(session);
    const cruda = await getHistorialDrogaCruda(tx, session.tenantId, input.drogaId, input.page, PAGE_SIZE_HISTORIAL_DROGA, acceso, input.partidaIds);
    return cruda ? armarHistorialDroga(cruda, acceso) : null;
  },
});

export async function getHistorialDroga(input: GetHistorialDrogaInput): Promise<HistorialDroga | null> {
  return getHistorialDrogaQuery.execute(input);
}
