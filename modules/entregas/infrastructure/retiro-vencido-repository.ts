/** Repository for the daily "retiro vencido" job (openspec/specs/retiro-vencido/spec.md RV1-RV3), running inside an open tenant tx. */
import type { Prisma } from "@/generated/prisma/client";
import { record as auditRecord, TipoAccion } from "@/shared/audit";

/** Uses `fsj.listar_tenants_activos()` because `fsj.tenant` is RLS-scoped. */
export async function listActiveTenantIds(tx: Prisma.TransactionClient): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM fsj.listar_tenants_activos() AS id`;
  return rows.map((r) => r.id);
}

/** Tenant's technical SISTEMA user (`es_tecnico = true`) for job audit rows. */
export async function getSistemaUsuarioId(tx: Prisma.TransactionClient, tenantId: string): Promise<string | null> {
  const row = await tx.usuario.findFirst({ where: { tenantId, esTecnico: true }, select: { id: true } });
  return row?.id ?? null;
}

export interface RecetaPorVencer {
  id: string;
  preparadaEn: Date;
}

/**
 * Locks expired PREPARADA recetas with `FOR UPDATE SKIP LOCKED` ordered by `id` so the job never blocks the mostrador,
 * avoids deadlocks across concurrent runs, and lets postgres re-check `estado = 'PREPARADA'` on the locked row.
 */
export async function lockRecetasPreparadasVencidas(tx: Prisma.TransactionClient, tenantId: string, corte: Date): Promise<RecetaPorVencer[]> {
  const rows = await tx.$queryRaw<{ id: string; preparada_en: Date }[]>`
    SELECT id, preparada_en
    FROM fsj.receta
    WHERE tenant_id = ${tenantId}::uuid
      AND estado = 'PREPARADA'
      AND preparada_en IS NOT NULL
      AND preparada_en < ${corte}::timestamptz
    ORDER BY id
    FOR UPDATE SKIP LOCKED
  `;
  return rows.map((r) => ({ id: r.id, preparadaEn: r.preparada_en }));
}

/** Moves locked recetas to RETIRO_VENCIDO (validated by INV-R08) and writes one CAMBIAR_ESTADO audit row per receta (RV3). */
export async function marcarRetiroVencido(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; sistemaId: string; recetas: RecetaPorVencer[]; diasRetiroVencido: number },
): Promise<number> {
  if (input.recetas.length === 0) return 0;
  const { count } = await tx.receta.updateMany({
    where: { tenantId: input.tenantId, id: { in: input.recetas.map((r) => r.id) }, estado: "PREPARADA" },
    data: { estado: "RETIRO_VENCIDO" },
  });
  // The rows are locked and were just read as PREPARADA: anything else is a bug, and the whole tenant's run rolls back.
  if (count !== input.recetas.length) {
    throw new Error(`marcarRetiroVencido: expected to move ${input.recetas.length} recetas, moved ${count}`);
  }
  for (const receta of input.recetas) {
    await auditRecord(tx, {
      tenantId: input.tenantId,
      usuarioId: input.sistemaId,
      entidad: "receta",
      entidadId: receta.id,
      accion: TipoAccion.CAMBIAR_ESTADO,
      valorAnterior: { estado: "PREPARADA" },
      valorNuevo: { estado: "RETIRO_VENCIDO" },
      motivo: "Proceso automático de retiro vencido",
      contexto: { origen: "vencer-retiros", diasRetiroVencido: input.diasRetiroVencido, preparadaEn: receta.preparadaEn.toISOString() },
    });
  }
  return count;
}
