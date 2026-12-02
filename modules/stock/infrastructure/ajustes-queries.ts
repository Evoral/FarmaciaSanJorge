import { Prisma } from "@/generated/prisma/client";
import type { MotivoAjuste as PrismaMotivoAjuste } from "@/generated/prisma/enums";
import { drogaCoincideSql } from "@/shared/db/busqueda-droga";

// `/stock/ajustes`: date filters use `fsj.jornada_de(registrado_en, tenant.zona_horaria)` (pharmacy business day, never UTC).

export interface AjusteListItem {
  id: string;
  registradoEn: Date;
  partidaId: string;
  lote: string;
  drogaId: string;
  drogaNombre: string;
  /** The droga unidad base (`cantidad` is recorded in it). */
  unidadId: string;
  unidadSimbolo: string;
  cantidad: string;
  motivoAjuste: PrismaMotivoAjuste;
  observacion: string | null;
  registradoPorNombre: string;
  registradoPorApellido: string;
  autorizadoPorNombre: string | null;
  autorizadoPorApellido: string | null;
}

export interface ListAjustesFilter {
  tenantId: string;
  /** Substring of the droga name or one of its vigente synonyms (accent-insensitive, shared/db/busqueda-droga.ts), or case-insensitive substring of the lote. */
  search?: string;
  motivoAjuste?: PrismaMotivoAjuste;
  desde?: string; // YYYY-MM-DD, jornada in the tenant's time zone (inclusive)
  hasta?: string; // YYYY-MM-DD, jornada in the tenant's time zone (inclusive)
  page: number;
  pageSize: number;
}

export interface ListAjustesResult {
  items: AjusteListItem[];
  total: number;
  page: number;
  pageSize: number;
  /** The tenant's time zone, so the page shows `registradoEn` in pharmacy time (the server runs in UTC). */
  zonaHoraria: string;
}

/** One row of `listAjustesSql`: every page column is NULL on the single row of an empty page. */
export interface ListAjustesRow {
  total: number;
  zona_horaria: string;
  id: string | null;
  registrado_en: Date | null;
  partida_id: string | null;
  lote: string | null;
  droga_id: string | null;
  droga_nombre: string | null;
  unidad_id: string | null;
  unidad_simbolo: string | null;
  cantidad: string | null;
  motivo_ajuste: PrismaMotivoAjuste | null;
  observacion: string | null;
  registrado_por_nombre: string | null;
  registrado_por_apellido: string | null;
  autorizado_por_nombre: string | null;
  autorizado_por_apellido: string | null;
}

/**
 * Built separately (like `listStockDrogasSql`) so tests/db/stock-ajustes-listado.test.ts
 * runs this EXACT statement on its raw `pg` connection. Same total-plus-page
 * shape as `listStockDrogasSql`: a page past the end still reports the real total.
 */
export function listAjustesSql(filter: ListAjustesFilter): Prisma.Sql {
  const search = filter.search?.trim() || null;
  const motivo = filter.motivoAjuste ?? null;
  const desde = filter.desde ?? null;
  const hasta = filter.hasta ?? null;
  const skip = (filter.page - 1) * filter.pageSize;

  return Prisma.sql`
    WITH filtrados AS (
      SELECT
        m.id,
        m.registrado_en,
        m.partida_id,
        p.lote,
        d.id AS droga_id,
        d.nombre AS droga_nombre,
        u.id AS unidad_id,
        u.simbolo AS unidad_simbolo,
        m.cantidad,
        m.motivo_ajuste,
        m.observacion,
        r.nombre AS registrado_por_nombre,
        r.apellido AS registrado_por_apellido,
        a.nombre AS autorizado_por_nombre,
        a.apellido AS autorizado_por_apellido
      FROM fsj.movimiento_stock m
      JOIN fsj.tenant tn ON tn.id = m.tenant_id
      JOIN fsj.partida p ON p.id = m.partida_id AND p.tenant_id = m.tenant_id
      JOIN fsj.droga d ON d.id = p.droga_id AND d.tenant_id = p.tenant_id
      JOIN fsj.unidad_medida u ON u.id = d.unidad_base_id
      JOIN fsj.usuario r ON r.id = m.registrado_por_id
      LEFT JOIN fsj.usuario a ON a.id = m.autorizado_por_id
      WHERE m.tenant_id = ${filter.tenantId}::uuid
        AND m.tipo = 'AJUSTE'
        AND (${search}::text IS NULL OR ${drogaCoincideSql("d", search)} OR p.lote ILIKE '%' || ${search}::text || '%')
        AND (${motivo}::text IS NULL OR m.motivo_ajuste::text = ${motivo}::text)
        AND (${desde}::date IS NULL OR fsj.jornada_de(m.registrado_en, tn.zona_horaria) >= ${desde}::date)
        AND (${hasta}::date IS NULL OR fsj.jornada_de(m.registrado_en, tn.zona_horaria) <= ${hasta}::date)
    )
    SELECT
      t.total,
      t.zona_horaria,
      f.id,
      f.registrado_en,
      f.partida_id,
      f.lote,
      f.droga_id,
      f.droga_nombre,
      f.unidad_id,
      f.unidad_simbolo,
      f.cantidad::text AS cantidad,
      f.motivo_ajuste::text AS motivo_ajuste,
      f.observacion,
      f.registrado_por_nombre,
      f.registrado_por_apellido,
      f.autorizado_por_nombre,
      f.autorizado_por_apellido
    FROM (
      SELECT
        (SELECT count(*)::int FROM filtrados) AS total,
        (SELECT zona_horaria FROM fsj.tenant WHERE id = ${filter.tenantId}::uuid) AS zona_horaria
    ) t
    LEFT JOIN LATERAL (
      SELECT *
      FROM filtrados
      ORDER BY registrado_en DESC, id DESC
      LIMIT ${filter.pageSize}::int OFFSET ${skip}::int
    ) f ON true
  `;
}

export async function listAjustes(tx: Prisma.TransactionClient, filter: ListAjustesFilter): Promise<ListAjustesResult> {
  const rows = await tx.$queryRaw<ListAjustesRow[]>(listAjustesSql(filter));
  if (!rows[0]) throw new Error(`listAjustes: no row for tenant ${filter.tenantId}`);

  return {
    items: rows
      .filter((row) => row.id !== null)
      .map((row) => ({
        id: row.id!,
        registradoEn: row.registrado_en!,
        partidaId: row.partida_id!,
        lote: row.lote!,
        drogaId: row.droga_id!,
        drogaNombre: row.droga_nombre!,
        unidadId: row.unidad_id!,
        unidadSimbolo: row.unidad_simbolo!,
        cantidad: row.cantidad!,
        motivoAjuste: row.motivo_ajuste!,
        observacion: row.observacion,
        registradoPorNombre: row.registrado_por_nombre!,
        registradoPorApellido: row.registrado_por_apellido!,
        autorizadoPorNombre: row.autorizado_por_nombre,
        autorizadoPorApellido: row.autorizado_por_apellido,
      })),
    total: rows[0].total,
    page: filter.page,
    pageSize: filter.pageSize,
    zonaHoraria: rows[0].zona_horaria,
  };
}
