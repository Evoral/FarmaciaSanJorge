/**
 * Moves `EN_ARCHIVO` lotes whose retention period (`periodo_hasta` + N years per `incluye_controladas`) is `<= fsj.jornada_actual(tenant)` to `PLAZO_CUMPLIDO`.
 * `runActualizarPlazosJob` runs without a session (exempted in `eslint.config.mjs` to open platform/tenant transactions directly) and isolates failures per tenant.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { withPlatformTransaction, withTenantTransaction } from "@/shared/db/transaction";
import { getLogger } from "@/shared/logging/logger";
import { listActiveTenantIds, getSistemaUsuarioId, moverPlazoCumplidoTenant, type LoteMovidoAPlazoCumplido } from "../infrastructure/archivo-repository";

export interface ActualizarPlazosOutput {
  cantidad: number;
  lotes: LoteMovidoAPlazoCumplido[];
}

export const actualizarPlazosCommand = defineCommand({
  name: "archivo.lotes.actualizarPlazos",
  permiso: "archivo.lotes.gestionar",
  input: z.object({}),
  audit: {
    skip: true,
    reason: "moverPlazoCumplidoTenant audits each moved lote individually (0..N rows, not a single entidadId) inside its own auditRecord calls -- see the repository function's doc comment.",
  },
  handler: async ({ tx, session }) => {
    const lotes = await moverPlazoCumplidoTenant(tx, session.tenantId, session.usuario.id, "Actualización manual de plazos de archivo (botón «Actualizar plazos»).");
    const output: ActualizarPlazosOutput = { cantidad: lotes.length, lotes };
    return { output };
  },
});

export async function actualizarPlazos(): Promise<ActualizarPlazosOutput> {
  return actualizarPlazosCommand.execute({});
}

export interface ResultadoJobTenant {
  tenantId: string;
  lotesMovidos: number;
  ok: boolean;
}

export interface ResultadoJob {
  tenantsProcesados: number;
  lotesMovidos: number;
  tenantsConError: number;
  detalle: ResultadoJobTenant[];
}

export async function runActualizarPlazosJob(): Promise<ResultadoJob> {
  const tenantIds = await withPlatformTransaction((tx) => listActiveTenantIds(tx));

  const detalle: ResultadoJobTenant[] = [];
  for (const tenantId of tenantIds) {
    try {
      const lotesMovidos = await withTenantTransaction(tenantId, async (tx) => {
        const sistemaId = await getSistemaUsuarioId(tx, tenantId);
        if (!sistemaId) {
          throw new Error(`No hay usuario SISTEMA para el tenant ${tenantId}`);
        }
        const lotes = await moverPlazoCumplidoTenant(tx, tenantId, sistemaId, "Proceso automático de plazos");
        return lotes.length;
      });
      detalle.push({ tenantId, lotesMovidos, ok: true });
    } catch (error) {
      // Per-tenant failure must never stop the rest.
      getLogger().error({ error, tenantId }, "plazos-archivo: job failed for tenant");
      detalle.push({ tenantId, lotesMovidos: 0, ok: false });
    }
  }

  return {
    tenantsProcesados: tenantIds.length,
    lotesMovidos: detalle.reduce((sum, d) => sum + d.lotesMovidos, 0),
    tenantsConError: detalle.filter((d) => !d.ok).length,
    detalle,
  };
}
