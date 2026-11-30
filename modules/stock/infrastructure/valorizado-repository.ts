/**
 * Value is always physical saldo (`cantidad_disponible`); `cantidad_reservada`
 * is informational only and never subtracted from `valor`.
 */
import type { Prisma } from "@/generated/prisma/client";
import { drogaCoincideSql } from "@/shared/db/busqueda-droga";

export interface ValorizadoFilter {
  tenantId: string;
  search?: string;
  incluirVencidas: boolean;
  soloConSaldo: boolean;
}

export interface ValorizadoItem {
  partidaId: string;
  drogaId: string;
  drogaNombre: string;
  lote: string;
  fechaVencimiento: string | null;
  cantidadDisponible: string;
  cantidadReservada: string;
  unidadId: string;
  unidadSimbolo: string;
  costoUnitario: string;
  valor: string;
}

export interface ValorizadoSubtotal {
  drogaId: string;
  drogaNombre: string;
  valorSubtotal: string;
  partidas: number;
}

export interface ListValorizadoResult {
  items: ValorizadoItem[];
  total: number;
  page: number;
  pageSize: number;
}

function toItem(row: {
  partida_id: string;
  droga_id: string;
  droga_nombre: string;
  lote: string;
  fecha_vencimiento: Date | null;
  cantidad_disponible: string;
  cantidad_reservada: string;
  unidad_id: string;
  unidad_simbolo: string;
  costo_unitario: string;
  valor: string;
}): ValorizadoItem {
  return {
    partidaId: row.partida_id,
    drogaId: row.droga_id,
    drogaNombre: row.droga_nombre,
    lote: row.lote,
    fechaVencimiento: row.fecha_vencimiento?.toISOString().slice(0, 10) ?? null,
    cantidadDisponible: row.cantidad_disponible,
    cantidadReservada: row.cantidad_reservada,
    unidadId: row.unidad_id,
    unidadSimbolo: row.unidad_simbolo,
    costoUnitario: row.costo_unitario,
    valor: row.valor,
  };
}

export async function listValorizado(
  tx: Prisma.TransactionClient,
  filter: ValorizadoFilter,
  page: number,
  pageSize: number,
): Promise<ListValorizadoResult> {
  const search = filter.search?.trim() || null;
  const skip = (page - 1) * pageSize;

  const rows = await tx.$queryRaw<
    {
      partida_id: string;
      droga_id: string;
      droga_nombre: string;
      lote: string;
      fecha_vencimiento: Date | null;
      cantidad_disponible: string;
      cantidad_reservada: string;
      unidad_id: string;
      unidad_simbolo: string;
      costo_unitario: string;
      valor: string;
    }[]
  >`
    SELECT
      p.id AS partida_id,
      d.id AS droga_id,
      d.nombre AS droga_nombre,
      p.lote,
      p.fecha_vencimiento_vigente AS fecha_vencimiento,
      p.cantidad_disponible::text AS cantidad_disponible,
      r.reservado::text AS cantidad_reservada,
      u.id AS unidad_id,
      u.simbolo AS unidad_simbolo,
      p.costo_unitario::text AS costo_unitario,
      (p.cantidad_disponible * p.costo_unitario)::text AS valor
    FROM fsj.partida p
    JOIN fsj.droga d ON d.tenant_id = p.tenant_id AND d.id = p.droga_id
    JOIN fsj.unidad_medida u ON u.id = d.unidad_base_id
    CROSS JOIN LATERAL (
      SELECT coalesce(sum(rs.cantidad), 0) AS reservado
      FROM fsj.reserva_stock rs
      JOIN fsj.preparacion rp ON rp.tenant_id = rs.tenant_id AND rp.id = rs.preparacion_id AND rp.estado = 'INICIADA'
      WHERE rs.tenant_id = p.tenant_id AND rs.partida_id = p.id
    ) r
    WHERE p.tenant_id = ${filter.tenantId}::uuid
      AND ${drogaCoincideSql("d", search)}
      AND (${filter.incluirVencidas} OR p.fecha_vencimiento_vigente IS NULL OR p.fecha_vencimiento_vigente >= fsj.jornada_actual(${filter.tenantId}::uuid))
      AND (NOT ${filter.soloConSaldo} OR p.cantidad_disponible > 0)
    ORDER BY d.nombre ASC, p.fecha_vencimiento_vigente ASC, p.lote ASC
    LIMIT ${pageSize} OFFSET ${skip}
  `;

  const totalRows = await tx.$queryRaw<{ total: bigint }[]>`
    SELECT count(*)::bigint AS total
    FROM fsj.partida p
    JOIN fsj.droga d ON d.tenant_id = p.tenant_id AND d.id = p.droga_id
    WHERE p.tenant_id = ${filter.tenantId}::uuid
      AND ${drogaCoincideSql("d", search)}
      AND (${filter.incluirVencidas} OR p.fecha_vencimiento_vigente IS NULL OR p.fecha_vencimiento_vigente >= fsj.jornada_actual(${filter.tenantId}::uuid))
      AND (NOT ${filter.soloConSaldo} OR p.cantidad_disponible > 0)
  `;

  return { items: rows.map(toItem), total: Number(totalRows[0]?.total ?? BigInt(0)), page, pageSize };
}

/** Per-droga subtotal over the WHOLE filtered set (never just the current page) -- SQL `SUM`, numeric end to end. */
export async function subtotalesValorizado(tx: Prisma.TransactionClient, filter: ValorizadoFilter): Promise<ValorizadoSubtotal[]> {
  const search = filter.search?.trim() || null;

  const rows = await tx.$queryRaw<{ droga_id: string; droga_nombre: string; valor_subtotal: string; partidas: bigint }[]>`
    SELECT
      d.id AS droga_id,
      d.nombre AS droga_nombre,
      coalesce(sum(p.cantidad_disponible * p.costo_unitario), 0)::text AS valor_subtotal,
      count(*) AS partidas
    FROM fsj.partida p
    JOIN fsj.droga d ON d.tenant_id = p.tenant_id AND d.id = p.droga_id
    WHERE p.tenant_id = ${filter.tenantId}::uuid
      AND ${drogaCoincideSql("d", search)}
      AND (${filter.incluirVencidas} OR p.fecha_vencimiento_vigente IS NULL OR p.fecha_vencimiento_vigente >= fsj.jornada_actual(${filter.tenantId}::uuid))
      AND (NOT ${filter.soloConSaldo} OR p.cantidad_disponible > 0)
    GROUP BY d.id, d.nombre
    ORDER BY d.nombre ASC
  `;

  return rows.map((row) => ({ drogaId: row.droga_id, drogaNombre: row.droga_nombre, valorSubtotal: row.valor_subtotal, partidas: Number(row.partidas) }));
}

/**
 * Walks every matching row in pages (export path -- same "async generator,
 * capped by the caller" shape as `modules/libro/infrastructure/asiento-repository.ts#iterarAsientosParaExportar`).
 */
export async function* iterarValorizadoParaExportar(
  tx: Prisma.TransactionClient,
  filter: ValorizadoFilter,
  pageSize: number,
): AsyncGenerator<ValorizadoItem[]> {
  let page = 1;
  for (;;) {
    const { items } = await listValorizado(tx, filter, page, pageSize);
    if (items.length === 0) return;
    yield items;
    if (items.length < pageSize) return;
    page += 1;
  }
}
