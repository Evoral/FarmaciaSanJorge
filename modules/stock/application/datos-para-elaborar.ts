import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { can } from "@/shared/auth/authorize";
import { NotFoundError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { formulasDeDrogasEnTx, type FormulaLeida } from "@/modules/drogas/application/formula-de-droga";
import { ordenarParaConsumo } from "../domain/reparto";
import { codigoLoteElaborado, prefijoLoteElaborado, type TipoElaboracion } from "../domain/elaboracion-lote";
import { getFechaActivacionContralor, jornadaActualTenant } from "../infrastructure/referencias-repository";
import {
  contarLotesConPrefijo,
  getDrogaProducida,
  listPartidasElegiblesParaElaborar,
  type DrogaProducida,
  type PartidaParaElaborar,
} from "../infrastructure/elaboracion-lote-repository";

const datosParaElaborarInput = z.object({
  drogaProducidaId: uuid,
  drogaIds: z.array(uuid).max(50).default([]),
});

export interface PartidaElegibleParaElaborar extends Omit<PartidaParaElaborar, "costoUnitario"> {
  costoUnitario: string | null;
}

export interface DatosParaElaborar {
  droga: DrogaProducida;
  formula: FormulaLeida | null;
  partidasPorDroga: Record<string, PartidaElegibleParaElaborar[]>;
  /** Shown only; the command assigns the code at commit under a per-tenant lock. */
  proximoLote: Record<TipoElaboracion, string>;
  jornada: string;
  contralorActivo: boolean;
}

export const datosParaElaborarQuery = defineQuery({
  name: "stock.lote.datos-para-elaborar",
  permiso: "stock.lote.elaborar",
  input: datosParaElaborarInput,
  handler: async ({ tx, session, input }): Promise<DatosParaElaborar> => {
    const tenantId = session.tenantId;
    const droga = await getDrogaProducida(tx, tenantId, input.drogaProducidaId);
    if (!droga) throw new NotFoundError("Droga no encontrada.");

    const formula = (await formulasDeDrogasEnTx(tx, tenantId, [droga.id])).get(droga.id) ?? null;
    const drogaIds = [...new Set([droga.id, ...(formula?.componentes.map((c) => c.drogaId) ?? []), ...input.drogaIds])];
    const jornada = await jornadaActualTenant(tx, tenantId);
    const conCosto = can(session, "stock.valorizado.ver");

    const partidas = await listPartidasElegiblesParaElaborar(tx, tenantId, drogaIds);
    const partidasPorDroga: Record<string, PartidaElegibleParaElaborar[]> = {};
    for (const drogaId of drogaIds) {
      partidasPorDroga[drogaId] = ordenarParaConsumo(
        partidas.filter((p) => p.drogaId === drogaId),
        jornada,
      ).map((p) => ({ ...p, costoUnitario: conCosto ? p.costoUnitario : null }));
    }

    return {
      droga,
      formula,
      partidasPorDroga,
      proximoLote: {
        DILUCION: codigoLoteElaborado("DILUCION", await contarLotesConPrefijo(tx, tenantId, prefijoLoteElaborado("DILUCION"))),
        FORMULA: codigoLoteElaborado("FORMULA", await contarLotesConPrefijo(tx, tenantId, prefijoLoteElaborado("FORMULA"))),
      },
      jornada,
      contralorActivo: (await getFechaActivacionContralor(tx, tenantId)) !== null,
    };
  },
});

export async function datosParaElaborar(input: { drogaProducidaId: string; drogaIds?: string[] }): Promise<DatosParaElaborar> {
  return datosParaElaborarQuery.execute(input);
}
