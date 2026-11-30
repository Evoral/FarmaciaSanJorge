/**
 * Daily "retiro vencido" job (openspec/specs/retiro-vencido/spec.md RV1-RV3, RV10): moves expired PREPARADA recetas to
 * RETIRO_VENCIDO. Runs without a user session, iterating each active tenant in its own transaction (idempotent; reads
 * `dias_retiro_vencido` and `fsj.jornada_actual` per run).
 */
import { withPlatformTransaction, withTenantTransaction } from "@/shared/db/transaction";
import { getLogger } from "@/shared/logging/logger";
import { instanteCorteRetiroVencido, retiroVencidoDesactivado } from "../domain/retiro-vencido";
import { getDiasRetiroVencido, jornadaActualTenant, zonaHorariaTenant } from "../infrastructure/entrega-repository";
import { getSistemaUsuarioId, listActiveTenantIds, lockRecetasPreparadasVencidas, marcarRetiroVencido } from "../infrastructure/retiro-vencido-repository";

export interface ResultadoVencerRetirosTenant {
  tenantId: string;
  vencidas: number;
  desactivado: boolean;
  error?: string;
}

export interface ResultadoVencerRetiros {
  tenantsProcesados: number;
  recetasVencidas: number;
  tenantsConError: number;
  detalle: ResultadoVencerRetirosTenant[];
}

export async function runVencerRetirosJob(): Promise<ResultadoVencerRetiros> {
  const tenantIds = await withPlatformTransaction((tx) => listActiveTenantIds(tx));

  const detalle: ResultadoVencerRetirosTenant[] = [];
  for (const tenantId of tenantIds) {
    try {
      const resultado = await withTenantTransaction(tenantId, async (tx): Promise<{ vencidas: number; desactivado: boolean }> => {
        const dias = await getDiasRetiroVencido(tx, tenantId);
        if (retiroVencidoDesactivado(dias)) return { vencidas: 0, desactivado: true };

        const sistemaId = await getSistemaUsuarioId(tx, tenantId);
        if (!sistemaId) throw new Error(`No hay usuario SISTEMA para el tenant ${tenantId}`);

        const corte = instanteCorteRetiroVencido(await jornadaActualTenant(tx, tenantId), dias, await zonaHorariaTenant(tx, tenantId));
        if (!corte) return { vencidas: 0, desactivado: true };

        const recetas = await lockRecetasPreparadasVencidas(tx, tenantId, corte);
        const vencidas = await marcarRetiroVencido(tx, { tenantId, sistemaId, recetas, diasRetiroVencido: dias });
        return { vencidas, desactivado: false };
      });
      detalle.push({ tenantId, ...resultado });
    } catch (error) {
      // A tenant's failure must never stop the rest.
      getLogger().error({ error, tenantId }, "retiros-vencidos: job failed for tenant");
      detalle.push({ tenantId, vencidas: 0, desactivado: false, error: error instanceof Error ? error.message : String(error) });
    }
  }

  return {
    tenantsProcesados: tenantIds.length,
    recetasVencidas: detalle.reduce((sum, d) => sum + d.vencidas, 0),
    tenantsConError: detalle.filter((d) => d.error !== undefined).length,
    detalle,
  };
}
