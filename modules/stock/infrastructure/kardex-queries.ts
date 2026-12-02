import { Prisma } from "@/generated/prisma/client";
import type { TipoMovimiento, MotivoAjuste as PrismaMotivoAjuste } from "@/generated/prisma/enums";
import { TIPOS_MOVIMIENTO_QUE_SUMAN } from "../domain/movimiento";
import { rangoDeJornadas } from "@/shared/time/jornada";
import { getZonaHorariaTenant } from "./referencias-repository";

export interface KardexItem {
  id: string;
  partidaId: string;
  drogaNombre: string;
  /** The droga unidad base (`cantidad` is recorded in it). */
  unidadId: string;
  unidadSimbolo: string;
  lote: string;
  tipo: TipoMovimiento;
  cantidad: string;
  motivoAjuste: PrismaMotivoAjuste | null;
  observacion: string | null;
  registradoPorNombre: string;
  registradoPorApellido: string;
  autorizadoPorNombre: string | null;
  autorizadoPorApellido: string | null;
  registradoEn: Date;
  /** The partida's balance right after this movement, in the droga unidad base. */
  saldoLote: string;
}

export interface KardexFilter {
  tenantId: string;
  partidaId?: string;
  drogaId?: string;
  tipo?: TipoMovimiento;
  desde?: string; // YYYY-MM-DD, jornada in the tenant's time zone (inclusive)
  hasta?: string; // YYYY-MM-DD, jornada in the tenant's time zone (inclusive)
  page: number;
  pageSize: number;
}

export interface KardexResult {
  items: KardexItem[];
  total: number;
  page: number;
  pageSize: number;
}

export async function kardexMovimientos(tx: Prisma.TransactionClient, filter: KardexFilter): Promise<KardexResult> {
  const where: Prisma.MovimientoStockWhereInput = { tenantId: filter.tenantId };
  if (filter.partidaId) where.partidaId = filter.partidaId;
  if (filter.drogaId) where.partida = { drogaId: filter.drogaId };
  if (filter.tipo) where.tipo = filter.tipo;
  if (filter.desde || filter.hasta) {
    // Calendar days in the pharmacy's time zone, not UTC (registrado_en is a timestamptz).
    const { desde, hastaExclusivo } = rangoDeJornadas(filter.desde, filter.hasta, await getZonaHorariaTenant(tx, filter.tenantId));
    where.registradoEn = {
      ...(desde ? { gte: desde } : {}),
      ...(hastaExclusivo ? { lt: hastaExclusivo } : {}),
    };
  }

  const skip = (filter.page - 1) * filter.pageSize;
  const total = await tx.movimientoStock.count({ where });
  const rows = await tx.movimientoStock.findMany({
    where,
    orderBy: [{ registradoEn: "desc" }, { id: "desc" }],
    skip,
    take: filter.pageSize,
    select: {
      id: true,
      partidaId: true,
      tipo: true,
      cantidad: true,
      motivoAjuste: true,
      observacion: true,
      registradoEn: true,
      partida: { select: { lote: true, droga: { select: { nombre: true, unidadBaseId: true, unidadBase: { select: { simbolo: true } } } } } },
      registradoPor: { select: { nombre: true, apellido: true } },
      autorizadoPor: { select: { nombre: true, apellido: true } },
    },
  });

  const saldos = await saldosLoteTrasMovimientos(tx, filter.tenantId, rows);

  return {
    items: rows.map((row) => ({
      id: row.id,
      partidaId: row.partidaId,
      drogaNombre: row.partida.droga.nombre,
      unidadId: row.partida.droga.unidadBaseId,
      unidadSimbolo: row.partida.droga.unidadBase.simbolo,
      lote: row.partida.lote,
      tipo: row.tipo,
      cantidad: row.cantidad.toString(),
      motivoAjuste: row.motivoAjuste,
      observacion: row.observacion,
      registradoPorNombre: row.registradoPor.nombre,
      registradoPorApellido: row.registradoPor.apellido,
      autorizadoPorNombre: row.autorizadoPor?.nombre ?? null,
      autorizadoPorApellido: row.autorizadoPor?.apellido ?? null,
      registradoEn: row.registradoEn,
      saldoLote: saldos.get(row.id) ?? "0",
    })),
    total,
    page: filter.page,
    pageSize: filter.pageSize,
  };
}

/**
 * Running balance over the partida's whole history, computed before any date/tipo filter so a filtered page still
 * shows the real balance. Same order as the kardex page (registrado_en, then id for movements of one transaction).
 */
async function saldosLoteTrasMovimientos(
  tx: Prisma.TransactionClient,
  tenantId: string,
  movimientos: readonly { id: string; partidaId: string }[],
): Promise<Map<string, string>> {
  if (movimientos.length === 0) return new Map();
  const ids = movimientos.map((m) => m.id);
  const partidaIds = [...new Set(movimientos.map((m) => m.partidaId))];
  const tiposQueSuman = [...TIPOS_MOVIMIENTO_QUE_SUMAN];
  const rows = await tx.$queryRaw<{ id: string; saldo: string }[]>`
    SELECT s.id, s.saldo::text AS saldo
    FROM (
      SELECT m.id,
        sum(CASE WHEN m.tipo::text = ANY(${tiposQueSuman}::text[]) THEN m.cantidad ELSE -m.cantidad END)
          OVER (PARTITION BY m.partida_id ORDER BY m.registrado_en, m.id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS saldo
      FROM fsj.movimiento_stock m
      WHERE m.tenant_id = ${tenantId}::uuid AND m.partida_id = ANY(${partidaIds}::uuid[])
    ) s
    WHERE s.id = ANY(${ids}::uuid[])
  `;
  return new Map(rows.map((row) => [row.id, row.saldo]));
}
