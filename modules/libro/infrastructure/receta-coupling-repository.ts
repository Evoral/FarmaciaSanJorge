/**
 * Couples `asiento_recetario` corrections with the underlying `receta` (per-item rule: the receta moves to
 * `ANULADA`—unless terminal—only once every item is "sin efecto"). Writes `tx.receta` directly because
 * `modules/recetas` commands open their own `withTenantTransaction` and cannot run inside this open tx.
 * Callers must invoke `desvincularRecetaPorAsiento` AFTER their asiento-side INSERT in the same tx so the
 * DB trigger has already flipped `estado` to `ANULADO` (INV-L09) and any `RECTIFICATIVO` row is visible.
 */
import { Prisma } from "@/generated/prisma/client";
import { TipoAccion, record as auditRecord } from "@/shared/audit";

/** Shared "sin efecto" predicate for SISTEMA asientos, used by both auto-anulación and direct-anulación checks. */
const ASIENTO_SIN_EFECTO = Prisma.sql`(
  a.estado = 'ANULADO'
  OR EXISTS (SELECT 1 FROM fsj.asiento_recetario r WHERE r.tenant_id = a.tenant_id AND r.asiento_original_id = a.id)
)`;

/** Resolves both legacy per-ítem and por-receta asientos; must match `fsj.receta_validar_anulacion_libro` (INV-R12). */
const JOIN_ASIENTO_SISTEMA = Prisma.sql`
  JOIN fsj.v_asiento_sistema_preparacion v ON v.tenant_id = p.tenant_id AND v.preparacion_id = p.id
  JOIN fsj.asiento_recetario a ON a.tenant_id = v.tenant_id AND a.id = v.asiento_recetario_id
`;

/** Local copy of terminal states to avoid a TS enum mismatch with Prisma's generated enum; includes ENVIADA_PEND_FIRMA because the preparado already left the farmacia. */
const ESTADOS_TERMINALES_RECETA: ReadonlySet<string> = new Set(["ENTREGADA", "ENVIADA_PEND_FIRMA", "ANULADA"]);

export interface DesvincularRecetaInput {
  tenantId: string;
  preparacionId: string | null;
  recetaId: string | null;
  numeroCorrelativo: string;
  motivo: string;
  usuarioId: string;
}

export interface RecetaDesvinculada {
  recetaId: string;
  estadoAnterior: string;
}

async function lockRecetaDeAsiento(
  tx: Prisma.TransactionClient,
  tenantId: string,
  asiento: { preparacionId: string | null; recetaId: string | null },
): Promise<{ id: string; estado: string } | null> {
  let recetaId = asiento.recetaId;
  if (!recetaId && asiento.preparacionId) {
    const preparacion = await tx.preparacion.findUnique({ where: { id: asiento.preparacionId, tenantId }, select: { itemRecetaId: true } });
    if (!preparacion) return null;

    const item = await tx.itemReceta.findUnique({ where: { id: preparacion.itemRecetaId, tenantId }, select: { recetaId: true } });
    if (!item) return null;
    recetaId = item.recetaId;
  }
  if (!recetaId) return null;

  await tx.$queryRaw`SELECT id FROM fsj.receta WHERE id = ${recetaId}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE`;

  return tx.receta.findUnique({ where: { id: recetaId, tenantId }, select: { id: true, estado: true } });
}

/**
 * True when the receta has >= 1 item and every item has a CONFIRMADA preparacion whose SISTEMA asiento
 * is sin efecto. Raw SQL because Prisma has no back-relation from `item_receta` to `preparacion`.
 */
async function todosLosItemsSinEfecto(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ total: number; sin_efecto: number }[]>`
    SELECT
      (SELECT count(*)::int FROM fsj.item_receta WHERE tenant_id = ${tenantId}::uuid AND receta_id = ${recetaId}::uuid) AS total,
      (
        SELECT count(DISTINCT ir.id)::int
        FROM fsj.item_receta ir
        JOIN fsj.preparacion p ON p.tenant_id = ir.tenant_id AND p.item_receta_id = ir.id AND p.estado = 'CONFIRMADA'
        ${JOIN_ASIENTO_SISTEMA}
        WHERE ir.tenant_id = ${tenantId}::uuid AND ir.receta_id = ${recetaId}::uuid
          AND ${ASIENTO_SIN_EFECTO}
      ) AS sin_efecto
  `;
  const row = rows[0];
  if (!row) return false;
  return row.total > 0 && row.total === row.sin_efecto;
}

export interface AsientoEnEfecto {
  itemRecetaId: string;
  asientoId: string;
  numeroCorrelativo: string;
}

/**
 * SISTEMA asientos still in effect per item; while any exists, direct receta anulación is blocked
 * so the libro and receta stay consistent.
 */
export async function asientosEnEfectoDeReceta(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<AsientoEnEfecto[]> {
  const rows = await tx.$queryRaw<{ item_receta_id: string; asiento_id: string; numero_correlativo: string }[]>`
    SELECT ir.id AS item_receta_id, a.id AS asiento_id, a.numero_correlativo::text AS numero_correlativo
    FROM fsj.item_receta ir
    JOIN fsj.preparacion p ON p.tenant_id = ir.tenant_id AND p.item_receta_id = ir.id AND p.estado = 'CONFIRMADA'
    ${JOIN_ASIENTO_SISTEMA}
    WHERE ir.tenant_id = ${tenantId}::uuid AND ir.receta_id = ${recetaId}::uuid
      AND NOT ${ASIENTO_SIN_EFECTO}
    ORDER BY a.numero_correlativo, ir.id
  `;
  return rows.map((r) => ({ itemRecetaId: r.item_receta_id, asientoId: r.asiento_id, numeroCorrelativo: r.numero_correlativo }));
}

export async function desvincularRecetaPorAsiento(tx: Prisma.TransactionClient, input: DesvincularRecetaInput): Promise<RecetaDesvinculada | null> {
  if (!input.preparacionId && !input.recetaId) return null;

  const receta = await lockRecetaDeAsiento(tx, input.tenantId, input);
  if (!receta) return null;
  if (ESTADOS_TERMINALES_RECETA.has(receta.estado)) return null;

  const todosSinEfecto = await todosLosItemsSinEfecto(tx, input.tenantId, receta.id);
  if (!todosSinEfecto) return null;

  const motivoAnulacion = `Todos los ítems quedaron sin efecto (último: asiento Nº ${input.numeroCorrelativo}): ${input.motivo}`;

  await tx.receta.update({ where: { id: receta.id, tenantId: input.tenantId }, data: { estado: "ANULADA", motivoAnulacion } });

  await auditRecord(tx, {
    tenantId: input.tenantId,
    usuarioId: input.usuarioId,
    entidad: "receta",
    entidadId: receta.id,
    accion: TipoAccion.ANULAR,
    motivo: motivoAnulacion,
    valorAnterior: { estado: receta.estado },
    valorNuevo: { estado: "ANULADA" },
  });

  return { recetaId: receta.id, estadoAnterior: receta.estado };
}
