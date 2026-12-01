/**
 * Prisma/SQL repository for `preparaciones`. Runs inside an open tenant transaction (`tx`).
 * Placeholder values (`PLACEHOLDER_UUID`, `PLACEHOLDER_DATE`, `0n`, `""`) are overwritten by `BEFORE INSERT`
 * DB triggers (Postgres validates NOT NULL/CHECK against the final row after BEFORE triggers run).
 */
import { Prisma } from "@/generated/prisma/client";
import type { EstadoPreparacion, EstadoReceta } from "@/generated/prisma/enums";
import { parseMesesVencimientoPreparado } from "../domain/vencimiento";
import { zonaHorariaTenant } from "./filtro-receta-sql";

export const PLACEHOLDER_UUID = "00000000-0000-0000-0000-000000000000";
export const PLACEHOLDER_DATE = new Date(0);

export async function jornadaActualTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const rows = await tx.$queryRaw<{ jornada: string }[]>`
    SELECT fsj.jornada_actual(${tenantId}::uuid)::text AS jornada
  `;
  if (!rows[0]) throw new Error(`jornadaActualTenant: no row for tenant ${tenantId}`);
  return rows[0].jornada;
}

export interface FichaParaIniciar {
  id: string;
  version: number;
  itemRecetaId: string;
  recetaId: string;
  recetaNumeroInterno: string;
  recetaEstado: EstadoReceta;
}

/**
 * Uses `pg_advisory_xact_lock` instead of `SELECT ... FOR UPDATE` because `fsj_app` has UPDATE revoked on
 * `fsj.ficha_tecnica` (Postgres requires UPDATE privilege for `FOR UPDATE`, which fails with 42501).
 */
export async function lockFichaTecnicaParaIniciar(tx: Prisma.TransactionClient, tenantId: string, fichaTecnicaId: string): Promise<boolean> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('ficha_tecnica:' || ${tenantId} || ':' || ${fichaTecnicaId}, 0))`;
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.ficha_tecnica WHERE id = ${fichaTecnicaId}::uuid AND tenant_id = ${tenantId}::uuid
  `;
  return rows.length === 1;
}

export async function getFichaParaIniciar(tx: Prisma.TransactionClient, tenantId: string, fichaTecnicaId: string): Promise<FichaParaIniciar | null> {
  const ficha = await tx.fichaTecnica.findUnique({
    where: { id: fichaTecnicaId, tenantId },
    select: { id: true, version: true, itemRecetaId: true, itemReceta: { select: { recetaId: true, receta: { select: { estado: true, numeroInterno: true } } } } },
  });
  if (!ficha) return null;
  return {
    id: ficha.id,
    version: ficha.version,
    itemRecetaId: ficha.itemRecetaId,
    recetaId: ficha.itemReceta.recetaId,
    recetaNumeroInterno: ficha.itemReceta.receta.numeroInterno.toString(),
    recetaEstado: ficha.itemReceta.receta.estado,
  };
}

export async function getPreparacionActivaDeFicha(
  tx: Prisma.TransactionClient,
  tenantId: string,
  fichaTecnicaId: string,
): Promise<{ id: string; estado: EstadoPreparacion } | null> {
  return tx.preparacion.findFirst({
    where: { tenantId, fichaTecnicaId, estado: { not: "DESCARTADA" } },
    select: { id: true, estado: true },
  });
}

/** Live preparación (INICIADA or CONFIRMADA) on any ficha version (R19, `uq_preparacion_item_viva`). Call after locking receta/ítem. */
export async function getPreparacionVivaDeItem(
  tx: Prisma.TransactionClient,
  tenantId: string,
  itemRecetaId: string,
): Promise<{ id: string; estado: EstadoPreparacion } | null> {
  return tx.preparacion.findFirst({
    where: { tenantId, itemRecetaId, estado: { in: ["INICIADA", "CONFIRMADA"] } },
    select: { id: true, estado: true },
  });
}

/** Locks `item_receta` `FOR UPDATE` (after receta lock) to serialize with `fichas.generar` between version check and INSERT. */
export async function lockItemRecetaParaReserva(tx: Prisma.TransactionClient, tenantId: string, itemRecetaId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.item_receta WHERE id = ${itemRecetaId}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE
  `;
  return rows.length === 1;
}

export async function getUltimaFichaDeItem(tx: Prisma.TransactionClient, tenantId: string, itemRecetaId: string): Promise<{ id: string; version: number } | null> {
  return tx.fichaTecnica.findFirst({ where: { tenantId, itemRecetaId }, orderBy: { version: "desc" }, select: { id: true, version: true } });
}

export async function insertPreparacion(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; fichaTecnicaId: string; iniciadaPorId: string },
): Promise<{ id: string }> {
  return tx.preparacion.create({
    data: {
      tenantId: input.tenantId,
      fichaTecnicaId: input.fichaTecnicaId,
      // Overwritten by BEFORE INSERT trigger.
      itemRecetaId: PLACEHOLDER_UUID,
      iniciadaPorId: input.iniciadaPorId,
    },
    select: { id: true },
  });
}

export interface PreparacionParaAccion {
  id: string;
  fichaTecnicaId: string;
  itemRecetaId: string;
  estado: EstadoPreparacion;
}

export async function lockPreparacionParaAccion(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.preparacion WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE
  `;
  return rows.length === 1;
}

/** Locks all preparaciones in deterministic id order in one statement. */
export async function lockPreparacionesParaAccion(tx: Prisma.TransactionClient, tenantId: string, ids: readonly string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.preparacion
    WHERE tenant_id = ${tenantId}::uuid AND id = ANY(${ids as string[]}::uuid[])
    ORDER BY id ASC
    FOR UPDATE
  `;
  return rows.map((r) => r.id);
}

/** Same relation order as `getRecetaDeToma` ("Ítem N", since `item_receta` has no order column); `null` if receta missing. */
export async function listItemIdsDeReceta(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<string[] | null> {
  const receta = await tx.receta.findUnique({ where: { id: recetaId, tenantId }, select: { items: { select: { id: true } } } });
  return receta ? receta.items.map((i) => i.id) : null;
}

export interface PreparacionVivaDeItem {
  id: string;
  itemRecetaId: string;
  estado: EstadoPreparacion;
  etiquetaId: string | null;
}

export async function listPreparacionesVivasDeItems(tx: Prisma.TransactionClient, tenantId: string, itemIds: readonly string[]): Promise<PreparacionVivaDeItem[]> {
  if (itemIds.length === 0) return [];
  const rows = await tx.preparacion.findMany({
    where: { tenantId, itemRecetaId: { in: [...itemIds] }, estado: { in: ["INICIADA", "CONFIRMADA"] } },
    select: { id: true, itemRecetaId: true, estado: true, etiqueta: { select: { id: true } } },
  });
  return rows.map((r) => ({ id: r.id, itemRecetaId: r.itemRecetaId, estado: r.estado, etiquetaId: r.etiqueta?.id ?? null }));
}

export async function getPreparacionParaAccion(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<PreparacionParaAccion | null> {
  return tx.preparacion.findUnique({
    where: { id, tenantId },
    select: { id: true, fichaTecnicaId: true, itemRecetaId: true, estado: true },
  });
}

export async function updatePreparacionDescartada(
  tx: Prisma.TransactionClient,
  tenantId: string,
  id: string,
  input: { motivoDescarte: string; descartadaPorId: string },
): Promise<void> {
  await tx.preparacion.update({
    where: { id, tenantId },
    data: { estado: "DESCARTADA", motivoDescarte: input.motivoDescarte, descartadaPorId: input.descartadaPorId, descartadaEn: new Date() },
  });
}

export async function lockRecetaParaTransicion(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.receta WHERE id = ${recetaId}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE
  `;
  return rows.length === 1;
}

export async function getRecetaEstado(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<EstadoReceta | null> {
  const receta = await tx.receta.findUnique({ where: { id: recetaId, tenantId }, select: { estado: true } });
  return receta?.estado ?? null;
}

export async function updateRecetaEstado(tx: Prisma.TransactionClient, tenantId: string, recetaId: string, estado: EstadoReceta): Promise<void> {
  await tx.receta.update({ where: { id: recetaId, tenantId }, data: { estado } });
}

/** Raw SQL because `ItemReceta` has no `preparaciones` back-relation in Prisma; drives EN_PREPARACION -> PREPARADA (INV-P03.4). */
export async function todosLosItemsConfirmados(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ total: number; confirmados: number }[]>`
    SELECT
      (SELECT count(*)::int FROM fsj.item_receta WHERE tenant_id = ${tenantId}::uuid AND receta_id = ${recetaId}::uuid) AS total,
      (SELECT count(DISTINCT p.item_receta_id)::int FROM fsj.preparacion p
        WHERE p.tenant_id = ${tenantId}::uuid AND p.estado = 'CONFIRMADA'
        AND p.item_receta_id IN (SELECT id FROM fsj.item_receta WHERE tenant_id = ${tenantId}::uuid AND receta_id = ${recetaId}::uuid)
      ) AS confirmados
  `;
  const row = rows[0];
  if (!row) return false;
  return row.total > 0 && row.total === row.confirmados;
}

/** Reads `meses_vencimiento_preparado` with defensive fallback to 3. */
export async function getMesesVencimientoPreparado(tx: Prisma.TransactionClient, tenantId: string): Promise<number> {
  const row = await tx.parametro.findUnique({
    where: { tenantId_clave: { tenantId, clave: "meses_vencimiento_preparado" } },
    select: { valor: true },
  });
  return parseMesesVencimientoPreparado(row?.valor);
}

export interface TomaDeReceta {
  id: string;
  numeroInterno: string;
  estado: EstadoReceta;
  tomadaPorId: string | null;
  tomadaPorNombre: string | null;
  tomadaEn: Date | null;
  zonaHoraria: string;
}

export async function getTomaDeReceta(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<TomaDeReceta | null> {
  const receta = await tx.receta.findUnique({
    where: { id: recetaId, tenantId },
    select: { id: true, numeroInterno: true, estado: true, tomadaPorId: true, tomadaEn: true, tomadaPor: { select: { nombre: true, apellido: true } } },
  });
  if (!receta) return null;
  return {
    id: receta.id,
    numeroInterno: receta.numeroInterno.toString(),
    estado: receta.estado,
    tomadaPorId: receta.tomadaPorId,
    tomadaPorNombre: receta.tomadaPor ? `${receta.tomadaPor.apellido}, ${receta.tomadaPor.nombre}` : null,
    tomadaEn: receta.tomadaEn,
    zonaHoraria: await zonaHorariaTenant(tx, tenantId),
  };
}

export interface AvanceDeItem {
  itemRecetaId: string;
  posicion: number;
  iniciada: boolean;
  confirmada: boolean;
}

export async function getAvanceItemsDeReceta(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<AvanceDeItem[]> {
  const rows = await tx.$queryRaw<{ item_receta_id: string; posicion: number; iniciada: boolean; confirmada: boolean }[]>`
    SELECT
      ir.id AS item_receta_id,
      row_number() OVER (ORDER BY ir.ctid)::int AS posicion,
      EXISTS (SELECT 1 FROM fsj.preparacion p WHERE p.tenant_id = ir.tenant_id AND p.item_receta_id = ir.id AND p.estado = 'INICIADA') AS iniciada,
      EXISTS (SELECT 1 FROM fsj.preparacion p WHERE p.tenant_id = ir.tenant_id AND p.item_receta_id = ir.id AND p.estado = 'CONFIRMADA') AS confirmada
    FROM fsj.item_receta ir
    WHERE ir.tenant_id = ${tenantId}::uuid AND ir.receta_id = ${recetaId}::uuid
    ORDER BY posicion
  `;
  return rows.map((r) => ({ itemRecetaId: r.item_receta_id, posicion: r.posicion, iniciada: r.iniciada, confirmada: r.confirmada }));
}

export async function setTomaDeReceta(tx: Prisma.TransactionClient, tenantId: string, recetaId: string, usuarioId: string): Promise<Date> {
  const rows = await tx.$queryRaw<{ tomada_en: Date }[]>`
    UPDATE fsj.receta
    SET tomada_por_id = ${usuarioId}::uuid, tomada_en = now()
    WHERE id = ${recetaId}::uuid AND tenant_id = ${tenantId}::uuid
    RETURNING tomada_en
  `;
  if (!rows[0]) throw new Error(`setTomaDeReceta: no receta ${recetaId}`);
  return rows[0].tomada_en;
}

export async function clearTomaDeReceta(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<void> {
  await tx.$executeRaw`
    UPDATE fsj.receta
    SET tomada_por_id = NULL, tomada_en = NULL
    WHERE id = ${recetaId}::uuid AND tenant_id = ${tenantId}::uuid
  `;
}

export interface RecetaDePreparacion {
  recetaId: string;
  estado: EstadoReceta;
  tomada: boolean;
  itemsSinConfirmar: number;
}

export async function getRecetaDePreparacion(tx: Prisma.TransactionClient, tenantId: string, itemRecetaId: string): Promise<RecetaDePreparacion | null> {
  const rows = await tx.$queryRaw<{ receta_id: string; estado: EstadoReceta; tomada: boolean; items_sin_confirmar: number }[]>`
    SELECT
      r.id AS receta_id,
      r.estado::text AS estado,
      (r.tomada_por_id IS NOT NULL) AS tomada,
      (
        SELECT count(*)::int
        FROM fsj.item_receta ir
        WHERE ir.tenant_id = r.tenant_id AND ir.receta_id = r.id
          AND NOT EXISTS (
            SELECT 1 FROM fsj.preparacion p
            WHERE p.tenant_id = ir.tenant_id AND p.item_receta_id = ir.id AND p.estado = 'CONFIRMADA'
          )
      ) AS items_sin_confirmar
    FROM fsj.item_receta i
    JOIN fsj.receta r ON r.tenant_id = i.tenant_id AND r.id = i.receta_id
    WHERE i.tenant_id = ${tenantId}::uuid AND i.id = ${itemRecetaId}::uuid
  `;
  const row = rows[0];
  return row ? { recetaId: row.receta_id, estado: row.estado, tomada: row.tomada, itemsSinConfirmar: row.items_sin_confirmar } : null;
}

export async function getPreparacionVivaDeFicha(
  tx: Prisma.TransactionClient,
  tenantId: string,
  fichaTecnicaId: string,
): Promise<{ id: string; estado: "INICIADA" | "CONFIRMADA" } | null> {
  const rows = await tx.preparacion.findMany({
    where: { tenantId, fichaTecnicaId, estado: { in: ["INICIADA", "CONFIRMADA"] } },
    select: { id: true, estado: true },
  });
  const viva = rows.find((r) => r.estado === "CONFIRMADA") ?? rows[0];
  return viva ? { id: viva.id, estado: viva.estado as "INICIADA" | "CONFIRMADA" } : null;
}
