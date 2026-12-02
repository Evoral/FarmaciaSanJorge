/** Stock reads use `fsj.v_stock_droga` (never summed in app code). */
import { Prisma } from "@/generated/prisma/client";
import type { OrdenStockDrogas } from "../domain/partida";
import { drogaCoincideSql, sinonimoCoincidenteSql } from "@/shared/db/busqueda-droga";

export interface StockDrogaItem {
  drogaId: string;
  drogaNombre: string;
  unidadId: string;
  unidadSimbolo: string;
  stockMinimo: string;
  /** PHYSICAL stock (what is in the bottles). */
  stockDisponible: string;
  /** Active ingredient (`stock_activo`): each partida weighted by its potencia; what the fichas draw. */
  stockActivo: string;
  /** `stock_activo < stock_minimo`, compared in SQL (numeric): the mínimo is in active terms (lotes-elaborados). */
  bajoMinimo: boolean;
  /** Earliest vencimiento VIGENTE (`fecha_vencimiento_vigente`) among partidas with balance (YYYY-MM-DD), `null` when none has balance. */
  proximoVencimiento: string | null;
  /** The synonym the search matched through, when the name itself did not match (openspec/specs/sinonimos-droga/spec.md). */
  sinonimoCoincidente: string | null;
}

export interface ListStockDrogasFilter {
  tenantId: string;
  search?: string;
  soloBajoMinimo?: boolean;
  soloSinStock?: boolean;
  /** Has a partida with balance expiring within `[jornada, jornada + diasAlertaVencimiento]` (same window as `alertasPorVencer`). */
  conPartidasPorVencer?: boolean;
  /** Has an already-expired partida that still carries balance (same rule as `alertasVencidasConSaldo`). */
  conPartidasVencidas?: boolean;
  soloControladas?: boolean;
  diasAlertaVencimiento: number;
  orden?: OrdenStockDrogas;
  page: number;
  pageSize: number;
}

export interface ListStockDrogasResult {
  items: StockDrogaItem[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * Joins `fsj.droga` with `fsj.v_stock_droga` in SQL so numeric comparisons and totals stay in Postgres;
 * LEFT JOINed to `(SELECT count(*))` so an out-of-range page still returns `total` (all-NULL row dropped below).
 * Built via `listStockDrogasSql` so DB tests can run the exact same statement on a raw `pg` connection.
 */
export async function listStockDrogas(tx: Prisma.TransactionClient, filter: ListStockDrogasFilter): Promise<ListStockDrogasResult> {
  const rows = await tx.$queryRaw<ListStockDrogasRow[]>(listStockDrogasSql(filter));

  return {
    items: rows
      .filter((row) => row.droga_id !== null)
      .map((row) => ({
        drogaId: row.droga_id!,
        drogaNombre: row.nombre!,
        unidadId: row.unidad_id!,
        unidadSimbolo: row.simbolo!,
        stockMinimo: row.stock_minimo!,
        stockDisponible: row.stock_disponible!,
        stockActivo: row.stock_activo!,
        bajoMinimo: row.bajo_minimo === true,
        proximoVencimiento: row.proximo_vencimiento,
        sinonimoCoincidente: row.sinonimo,
      })),
    total: rows[0]?.total ?? 0,
    page: filter.page,
    pageSize: filter.pageSize,
  };
}

/** One row of `listStockDrogasSql`: every page column is NULL on the single row of an empty page. */
export interface ListStockDrogasRow {
  total: number;
  droga_id: string | null;
  nombre: string | null;
  unidad_id: string | null;
  simbolo: string | null;
  stock_minimo: string | null;
  stock_disponible: string | null;
  stock_activo: string | null;
  bajo_minimo: boolean | null;
  proximo_vencimiento: string | null;
  sinonimo: string | null;
}

export function listStockDrogasSql(filter: ListStockDrogasFilter): Prisma.Sql {
  const search = filter.search?.trim() || null;
  const skip = (filter.page - 1) * filter.pageSize;
  const orden = filter.orden ?? "nombre";

  return Prisma.sql`
    WITH filtradas AS (
      SELECT
        d.id AS droga_id,
        d.nombre,
        u.id AS unidad_id,
        u.simbolo,
        d.stock_minimo,
        ${sinonimoCoincidenteSql("d", search)} AS sinonimo,
        coalesce(v.stock_disponible, 0) AS stock_disponible,
        coalesce(v.stock_activo, 0) AS stock_activo,
        coalesce(v.stock_disponible, 0) * u.factor_a_base AS stock_en_base,
        (
          SELECT min(p.fecha_vencimiento_vigente)
          FROM fsj.partida p
          WHERE p.tenant_id = d.tenant_id AND p.droga_id = d.id AND p.cantidad_disponible > 0
        ) AS proximo_vencimiento
      FROM fsj.droga d
      JOIN fsj.unidad_medida u ON u.id = d.unidad_base_id
      LEFT JOIN fsj.v_stock_droga v ON v.tenant_id = d.tenant_id AND v.droga_id = d.id
      WHERE d.tenant_id = ${filter.tenantId}::uuid
        AND d.fecha_baja IS NULL
        AND ${drogaCoincideSql("d", search)}
        AND (NOT ${filter.soloControladas ?? false}::boolean OR d.es_controlada)
        AND (NOT ${filter.soloBajoMinimo ?? false}::boolean OR coalesce(v.stock_activo, 0) < d.stock_minimo)
        AND (NOT ${filter.soloSinStock ?? false}::boolean OR coalesce(v.stock_disponible, 0) = 0)
        AND (
          NOT ${filter.conPartidasPorVencer ?? false}::boolean
          OR EXISTS (
            SELECT 1
            FROM fsj.partida p
            WHERE p.tenant_id = d.tenant_id
              AND p.droga_id = d.id
              AND p.cantidad_disponible > 0
              AND p.fecha_vencimiento_vigente >= fsj.jornada_actual(${filter.tenantId}::uuid)
              AND p.fecha_vencimiento_vigente <= (fsj.jornada_actual(${filter.tenantId}::uuid) + (${filter.diasAlertaVencimiento}::int || ' days')::interval)
          )
        )
        AND (
          NOT ${filter.conPartidasVencidas ?? false}::boolean
          OR EXISTS (
            SELECT 1
            FROM fsj.partida p
            WHERE p.tenant_id = d.tenant_id
              AND p.droga_id = d.id
              AND p.cantidad_disponible > 0
              AND p.fecha_vencimiento_vigente < fsj.jornada_actual(${filter.tenantId}::uuid)
          )
        )
    )
    SELECT
      t.total,
      f.droga_id,
      f.nombre,
      f.unidad_id,
      f.simbolo,
      f.stock_minimo::text AS stock_minimo,
      f.stock_disponible::text AS stock_disponible,
      f.stock_activo::text AS stock_activo,
      f.stock_activo < f.stock_minimo AS bajo_minimo,
      f.proximo_vencimiento::text AS proximo_vencimiento,
      f.sinonimo
    FROM (SELECT count(*)::int AS total FROM filtradas) t
    LEFT JOIN LATERAL (
      SELECT *
      FROM filtradas
      ORDER BY
        CASE WHEN ${orden}::text = 'stock' THEN stock_en_base END ASC,
        CASE WHEN ${orden}::text = 'vencimiento' THEN proximo_vencimiento END ASC NULLS LAST,
        nombre ASC,
        droga_id ASC
      LIMIT ${filter.pageSize}::int OFFSET ${skip}::int
    ) f ON true
  `;
}

/** One droga's exact stock (`fsj.v_stock_droga`): físico and activo, in its unidad base. `null` if the droga does not exist. */
export interface StockDeDroga {
  disponible: string;
  activo: string;
  unidadSimbolo: string;
}

export async function getStockDeDroga(tx: Prisma.TransactionClient, tenantId: string, drogaId: string): Promise<StockDeDroga | null> {
  const rows = await tx.$queryRaw<{ stock_disponible: string; stock_activo: string; simbolo: string }[]>`
    SELECT coalesce(v.stock_disponible, 0)::text AS stock_disponible, coalesce(v.stock_activo, 0)::text AS stock_activo, u.simbolo
    FROM fsj.droga d
    JOIN fsj.unidad_medida u ON u.id = d.unidad_base_id
    LEFT JOIN fsj.v_stock_droga v ON v.tenant_id = d.tenant_id AND v.droga_id = d.id
    WHERE d.tenant_id = ${tenantId}::uuid AND d.id = ${drogaId}::uuid
  `;
  const row = rows[0];
  return row ? { disponible: row.stock_disponible, activo: row.stock_activo, unidadSimbolo: row.simbolo } : null;
}
