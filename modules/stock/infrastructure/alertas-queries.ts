import { Prisma } from "@/generated/prisma/client";
import { ETIQUETA_ELABORADO_EN_FARMACIA, ETIQUETA_SIN_PROVEEDOR } from "@/shared/labels/enum-labels";

// Alertas: "por vencer" and "vencidas" key off `fsj.jornada_actual`, never `new Date()` / CURRENT_DATE.

/** A droga whose ACTIVE stock (`stock_activo`) is below its `stock_minimo`. */
export interface AlertaBajoMinimo {
  drogaId: string;
  drogaNombre: string;
  stockMinimo: string;
  stockDisponible: string;
  stockActivo: string;
}

export async function alertasBajoMinimo(tx: Prisma.TransactionClient, tenantId: string): Promise<AlertaBajoMinimo[]> {
  const rows = await tx.$queryRaw<{ droga_id: string; nombre: string; stock_minimo: string; stock_disponible: string; stock_activo: string }[]>`
    SELECT d.id AS droga_id, d.nombre, d.stock_minimo::text, coalesce(v.stock_disponible, 0)::text AS stock_disponible,
      coalesce(v.stock_activo, 0)::text AS stock_activo
    FROM fsj.droga d
    LEFT JOIN fsj.v_stock_droga v ON v.tenant_id = d.tenant_id AND v.droga_id = d.id
    WHERE d.tenant_id = ${tenantId}::uuid AND d.fecha_baja IS NULL
      AND coalesce(v.stock_activo, 0) < d.stock_minimo
    ORDER BY d.nombre ASC
  `;
  return rows.map((row) => ({
    drogaId: row.droga_id,
    drogaNombre: row.nombre,
    stockMinimo: row.stock_minimo,
    stockDisponible: row.stock_disponible,
    stockActivo: row.stock_activo,
  }));
}

/** How many drogas `alertasBajoMinimo` above would list (keep them in sync): one aggregate for the app-wide banner. */
export async function contarDrogasBajoMinimo(tx: Prisma.TransactionClient, tenantId: string): Promise<number> {
  const rows = await tx.$queryRaw<{ cantidad: number }[]>`
    SELECT count(*)::int AS cantidad
    FROM fsj.droga d
    LEFT JOIN fsj.v_stock_droga v ON v.tenant_id = d.tenant_id AND v.droga_id = d.id
    WHERE d.tenant_id = ${tenantId}::uuid AND d.fecha_baja IS NULL
      AND coalesce(v.stock_activo, 0) < d.stock_minimo
  `;
  return rows[0]?.cantidad ?? 0;
}

export interface AlertaPorVencer {
  partidaId: string;
  drogaId: string;
  drogaNombre: string;
  lote: string;
  proveedorRazonSocial: string;
  /** In the droga's unidad base (`unidadBaseId` / `unidadBaseSimbolo`). */
  cantidadDisponible: string;
  unidadBaseId: string;
  unidadBaseSimbolo: string;
  /** The vencimiento VIGENTE. */
  fechaVencimiento: Date;
  /** The ORIGINAL (printed) vencimiento; differs from `fechaVencimiento` only when `reanalizada`. */
  fechaVencimientoOriginal: Date;
  /** A DROGA partida: blocked when vencida until the DT acts; re-analysable (openspec/specs/reanalisis-partida/spec.md). */
  esDroga: boolean;
  reanalizada: boolean;
}

/** Expired partida with balance: `esDroga` blocks until DT acts (openspec/specs/reanalisis-partida/spec.md); insumos suggest a VENCIMIENTO ajuste. */
export type AlertaVencidaConSaldo = AlertaPorVencer;

interface AlertaVencimientoRow {
  partida_id: string;
  droga_id: string;
  nombre: string;
  lote: string;
  proveedor_razon_social: string;
  cantidad_disponible: string;
  unidad_base_id: string;
  unidad_base_simbolo: string;
  fecha_vencimiento_vigente: Date;
  fecha_vencimiento: Date;
  es_droga: boolean;
  reanalizada: boolean;
}

function alertaDesdeRow(row: AlertaVencimientoRow): AlertaPorVencer {
  return {
    partidaId: row.partida_id,
    drogaId: row.droga_id,
    drogaNombre: row.nombre,
    lote: row.lote,
    proveedorRazonSocial: row.proveedor_razon_social,
    cantidadDisponible: row.cantidad_disponible,
    unidadBaseId: row.unidad_base_id,
    unidadBaseSimbolo: row.unidad_base_simbolo,
    fechaVencimiento: row.fecha_vencimiento_vigente,
    fechaVencimientoOriginal: row.fecha_vencimiento,
    esDroga: row.es_droga,
    reanalizada: row.reanalizada,
  };
}

/** Partidas with balance whose vencimiento VIGENTE falls within `[jornadaActual, jornadaActual + diasAlerta]` -- excludes already-expired ones (those are `alertasVencidasConSaldo`'s job). */
export async function alertasPorVencer(tx: Prisma.TransactionClient, tenantId: string, diasAlerta: number): Promise<AlertaPorVencer[]> {
  const rows = await tx.$queryRaw<AlertaVencimientoRow[]>`
    SELECT p.id AS partida_id, d.id AS droga_id, d.nombre, p.lote, coalesce(pv.razon_social, CASE WHEN p.origen = 'ELABORACION_PROPIA' THEN ${ETIQUETA_ELABORADO_EN_FARMACIA} ELSE ${ETIQUETA_SIN_PROVEEDOR} END) AS proveedor_razon_social,
      p.cantidad_disponible::text, u.id AS unidad_base_id, u.simbolo AS unidad_base_simbolo,
      p.fecha_vencimiento_vigente, p.fecha_vencimiento,
      d.clase = 'DROGA' AS es_droga, p.fecha_vencimiento_vigente IS DISTINCT FROM p.fecha_vencimiento AS reanalizada
    FROM fsj.partida p
    JOIN fsj.droga d ON d.tenant_id = p.tenant_id AND d.id = p.droga_id
    LEFT JOIN fsj.proveedor pv ON pv.tenant_id = p.tenant_id AND pv.id = p.proveedor_id
    JOIN fsj.unidad_medida u ON u.id = d.unidad_base_id
    WHERE p.tenant_id = ${tenantId}::uuid
      AND p.cantidad_disponible > 0
      AND p.fecha_vencimiento_vigente >= fsj.jornada_actual(${tenantId}::uuid)
      AND p.fecha_vencimiento_vigente <= (fsj.jornada_actual(${tenantId}::uuid) + (${diasAlerta}::int || ' days')::interval)
    ORDER BY p.fecha_vencimiento_vigente ASC
  `;
  return rows.map(alertaDesdeRow);
}

export async function alertasVencidasConSaldo(tx: Prisma.TransactionClient, tenantId: string): Promise<AlertaVencidaConSaldo[]> {
  const rows = await tx.$queryRaw<AlertaVencimientoRow[]>`
    SELECT p.id AS partida_id, d.id AS droga_id, d.nombre, p.lote, coalesce(pv.razon_social, CASE WHEN p.origen = 'ELABORACION_PROPIA' THEN ${ETIQUETA_ELABORADO_EN_FARMACIA} ELSE ${ETIQUETA_SIN_PROVEEDOR} END) AS proveedor_razon_social,
      p.cantidad_disponible::text, u.id AS unidad_base_id, u.simbolo AS unidad_base_simbolo,
      p.fecha_vencimiento_vigente, p.fecha_vencimiento,
      d.clase = 'DROGA' AS es_droga, p.fecha_vencimiento_vigente IS DISTINCT FROM p.fecha_vencimiento AS reanalizada
    FROM fsj.partida p
    JOIN fsj.droga d ON d.tenant_id = p.tenant_id AND d.id = p.droga_id
    LEFT JOIN fsj.proveedor pv ON pv.tenant_id = p.tenant_id AND pv.id = p.proveedor_id
    JOIN fsj.unidad_medida u ON u.id = d.unidad_base_id
    WHERE p.tenant_id = ${tenantId}::uuid
      AND p.cantidad_disponible > 0
      AND p.fecha_vencimiento_vigente < fsj.jornada_actual(${tenantId}::uuid)
    ORDER BY p.fecha_vencimiento_vigente ASC
  `;
  return rows.map(alertaDesdeRow);
}

export interface ResumenVencimientosDrogas {
  /** Distinct DROGA drogas (insumos excluded) with a vencida partida that still has balance. */
  drogasVencidas: number;
  /** Distinct DROGA drogas with a partida por vencer (balance, vigente date within the alert window). */
  drogasPorVencer: number;
}

/**
 * One aggregate row for the app-wide banner: the same predicates as `alertasVencidasConSaldo` /
 * `alertasPorVencer` above (keep them in sync), restricted to DROGA partidas -- the ones that wait on the DT
 * (openspec/specs/reanalisis-partida/spec.md) -- and counted per droga instead of listed.
 */
export async function resumenVencimientosDrogas(tx: Prisma.TransactionClient, tenantId: string, diasAlerta: number): Promise<ResumenVencimientosDrogas> {
  const rows = await tx.$queryRaw<{ drogas_vencidas: number; drogas_por_vencer: number }[]>`
    WITH j AS (SELECT fsj.jornada_actual(${tenantId}::uuid) AS jornada)
    SELECT
      (count(DISTINCT p.droga_id) FILTER (WHERE p.fecha_vencimiento_vigente < j.jornada))::int AS drogas_vencidas,
      (count(DISTINCT p.droga_id) FILTER (
        WHERE p.fecha_vencimiento_vigente >= j.jornada
          AND p.fecha_vencimiento_vigente <= (j.jornada + (${diasAlerta}::int || ' days')::interval)
      ))::int AS drogas_por_vencer
    FROM fsj.partida p
    JOIN fsj.droga d ON d.tenant_id = p.tenant_id AND d.id = p.droga_id
    CROSS JOIN j
    WHERE p.tenant_id = ${tenantId}::uuid
      AND p.cantidad_disponible > 0
      AND d.clase = 'DROGA'
  `;
  return { drogasVencidas: rows[0]?.drogas_vencidas ?? 0, drogasPorVencer: rows[0]?.drogas_por_vencer ?? 0 };
}
