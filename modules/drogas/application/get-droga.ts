import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { uuid } from "@/shared/validation";
import { getDrogaParaAccion, tieneAlgunaPartida } from "../infrastructure/droga-repository";
import type { DrogaParaAccion } from "../infrastructure/droga-repository";
import { listSinonimosDeDroga, type SinonimoDroga } from "../infrastructure/sinonimo-repository";

export type { SinonimoDroga };

const getDrogaInput = z.object({ id: uuid });

export interface DrogaDetalle extends DrogaParaAccion {
  /** When true, the UI disables unidadBaseId/esControlada/tipoControl (enforced in `editarDroga`). */
  tienePartidas: boolean;
  /** Vigente synonyms (openspec/specs/sinonimos-droga/spec.md), alphabetical. */
  sinonimos: SinonimoDroga[];
}

export const getDrogaQuery = defineQuery({
  name: "drogas.ver",
  permiso: "drogas.editar",
  input: getDrogaInput,
  handler: async ({ tx, session, input }): Promise<DrogaDetalle | null> => {
    const droga = await getDrogaParaAccion(tx, session.tenantId, input.id);
    if (!droga) return null;
    const tienePartidas = await tieneAlgunaPartida(tx, session.tenantId, input.id);
    const sinonimos = await listSinonimosDeDroga(tx, session.tenantId, input.id);
    return { ...droga, tienePartidas, sinonimos };
  },
});

export async function getDroga(id: string): Promise<DrogaDetalle | null> {
  return getDrogaQuery.execute({ id });
}
