import { Prisma } from "@/generated/prisma/client";
import type { OrigenPartida } from "@/generated/prisma/enums";
import { etiquetaSinProveedor } from "@/shared/labels/enum-labels";
import { mapPartidaActividadDbError } from "./ingreso-repository";

// Lock-before-read: lock the row in ONE statement, then decide from a FRESH read.

export interface PartidaParaAccion {
  id: string;
  drogaId: string;
  drogaNombre: string;
  /** Only a `DROGA` partida admits a reanálisis. */
  drogaClase: string;
  tipoControl?: string | null;
  /** The droga unidad base -- every quantity of the partida is recorded in it. */
  unidadBaseId: string;
  unidadBaseSimbolo: string;
  proveedorId: string | null;
  proveedorRazonSocial: string;
  lote: string;
  costoUnitario: string;
  cantidadInicial: string;
  cantidadDisponible: string;
  fechaIngreso: Date;
  /** The ORIGINAL expiry printed on the lot; `null` = does not expire. Never changes. */
  fechaVencimiento: Date | null;
  /** The vencimiento VIGENTE: the latest reanálisis, else `fechaVencimiento`. Every expiry decision uses this one. */
  fechaVencimientoVigente: Date | null;
  fechaApertura: Date | null;
  /** Declared purity (percent), `null` = 100%. */
  potenciaDeclarada: string | null;
  /** Declared activity (U.I./g), exclusive with `potenciaDeclarada`. */
  actividadDeclarada: string | null;
  seDosificaEnUi: boolean;
  admiteConcentracion: boolean;
  /** COMPRA, EXISTENCIA_INICIAL (openspec/specs/existencia-inicial/spec.md R10), or ELABORACION_PROPIA. */
  origen: OrigenPartida;
}

export async function getPartidaParaAccion(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<PartidaParaAccion | null> {
  const row = await tx.partida.findUnique({
    where: { id, tenantId },
    select: {
      id: true,
      drogaId: true,
      proveedorId: true,
      lote: true,
      costoUnitario: true,
      cantidadInicial: true,
      cantidadDisponible: true,
      fechaIngreso: true,
      fechaVencimiento: true,
      fechaVencimientoVigente: true,
      fechaApertura: true,
      potenciaDeclarada: true,
      actividadDeclarada: true,
      origen: true,
      droga: { select: { nombre: true, clase: true, tipoControl: true, seDosificaEnUi: true, admiteConcentracion: true, unidadBaseId: true, unidadBase: { select: { simbolo: true } } } },
      proveedor: { select: { razonSocial: true } },
    },
  });
  if (!row) return null;
  return {
    id: row.id,
    drogaId: row.drogaId,
    drogaNombre: row.droga.nombre,
    drogaClase: row.droga.clase,
    unidadBaseId: row.droga.unidadBaseId,
    unidadBaseSimbolo: row.droga.unidadBase.simbolo,
    proveedorId: row.proveedorId,
    proveedorRazonSocial: row.proveedor?.razonSocial ?? etiquetaSinProveedor(row.origen),
    lote: row.lote,
    costoUnitario: row.costoUnitario.toString(),
    cantidadInicial: row.cantidadInicial.toString(),
    cantidadDisponible: row.cantidadDisponible.toString(),
    fechaIngreso: row.fechaIngreso,
    fechaVencimiento: row.fechaVencimiento,
    fechaVencimientoVigente: row.fechaVencimientoVigente,
    fechaApertura: row.fechaApertura,
    potenciaDeclarada: row.potenciaDeclarada?.toString() ?? null,
    actividadDeclarada: row.actividadDeclarada?.toString() ?? null,
    seDosificaEnUi: row.droga.seDosificaEnUi,
    admiteConcentracion: row.droga.admiteConcentracion,
    tipoControl: row.droga.tipoControl,
    origen: row.origen,
  };
}

/**
 * Locks the partida row (`FOR UPDATE`) before reading its balance in a fresh query
 * so concurrent writes serialize instead of reading stale state. Returns `false` if not found.
 */
export async function lockPartidaParaAccion(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.partida WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE
  `;
  return rows.length === 1;
}

/**
 * What preparaciones INICIADA reserved from each of `partidaIds` (`fsj.reserva_stock`), for listings:
 * ONE grouped query per page; partidas without reserva are absent (= 0). Same rule as `getReservadoEnPreparacion`.
 */
export async function reservadoPorPartida(tx: Prisma.TransactionClient, tenantId: string, partidaIds: readonly string[]): Promise<Map<string, string>> {
  if (partidaIds.length === 0) return new Map();
  const rows = await tx.$queryRaw<{ partida_id: string; cantidad: string }[]>`
    SELECT rs.partida_id, sum(rs.cantidad)::text AS cantidad
    FROM fsj.reserva_stock rs
    JOIN fsj.preparacion p ON p.tenant_id = rs.tenant_id AND p.id = rs.preparacion_id AND p.estado = 'INICIADA'
    WHERE rs.tenant_id = ${tenantId}::uuid AND rs.partida_id = ANY(${[...partidaIds]}::uuid[]) AND rs.cantidad > 0
    GROUP BY rs.partida_id
  `;
  return new Map(rows.map((r) => [r.partida_id, r.cantidad]));
}

/**
 * Stock of `partidaId` reserved by preparaciones INICIADA (openspec/specs/reserva-stock-preparacion/spec.md).
 * Read AFTER `lockPartidaParaAccion`: a reserva is written only under the same partida lock.
 */
export async function getReservadoEnPreparacion(
  tx: Prisma.TransactionClient,
  tenantId: string,
  partidaId: string,
  excluirPreparacionId: string | null = null,
): Promise<{ cantidad: string; recetas: string[] }> {
  const rows = await tx.$queryRaw<{ cantidad: string; recetas: string[] | null }[]>`
    SELECT coalesce(sum(rs.cantidad), 0)::text AS cantidad, array_agg(DISTINCT r.numero_interno::text) AS recetas
    FROM fsj.reserva_stock rs
    JOIN fsj.preparacion p ON p.tenant_id = rs.tenant_id AND p.id = rs.preparacion_id AND p.estado = 'INICIADA'
    JOIN fsj.item_receta ir ON ir.tenant_id = p.tenant_id AND ir.id = p.item_receta_id
    JOIN fsj.receta r ON r.tenant_id = ir.tenant_id AND r.id = ir.receta_id
    WHERE rs.tenant_id = ${tenantId}::uuid AND rs.partida_id = ${partidaId}::uuid AND rs.cantidad > 0
      AND rs.preparacion_id IS DISTINCT FROM ${excluirPreparacionId}::uuid
  `;
  return { cantidad: rows[0]?.cantidad ?? "0", recetas: (rows[0]?.recetas ?? []).sort() };
}

// `fsj_app` has UPDATE grant on `costo_unitario` only; optimistic concurrency checks the old value
// (does not alter historical calculations).

export interface CorregirCostoInput {
  tenantId: string;
  id: string;
  costoUnitarioNuevo: string;
  costoUnitarioAnterior: string;
}

export async function updateCostoPartida(tx: Prisma.TransactionClient, input: CorregirCostoInput): Promise<boolean> {
  const result = await tx.partida.updateMany({
    where: { id: input.id, tenantId: input.tenantId, costoUnitario: input.costoUnitarioAnterior },
    data: { costoUnitario: input.costoUnitarioNuevo },
  });
  return result.count === 1;
}

export interface CorregirPotenciaInput {
  tenantId: string;
  id: string;
  potenciaNueva: string | null;
  potenciaAnterior: string | null;
}

/**
 * Updates `partida.potencia_declarada` with optimistic concurrency against `potenciaAnterior`.
 * NULL = 100% (no correction).
 */
export async function updatePotenciaPartida(tx: Prisma.TransactionClient, input: CorregirPotenciaInput): Promise<boolean> {
  try {
    const result = await tx.partida.updateMany({
      where: {
        id: input.id,
        tenantId: input.tenantId,
        potenciaDeclarada: input.potenciaAnterior !== null ? new Prisma.Decimal(input.potenciaAnterior) : null,
      },
      data: {
        potenciaDeclarada: input.potenciaNueva !== null ? new Prisma.Decimal(input.potenciaNueva) : null,
      },
    });
    return result.count === 1;
  } catch (e) {
    mapPartidaActividadDbError(e, { potencia: "potenciaDeclaradaNueva" });
  }
}

export interface CorregirActividadInput {
  tenantId: string;
  id: string;
  actividadNueva: string;
  actividadAnterior: string;
}

/**
 * Updates `partida.actividad_declarada` (U.I./g) with optimistic concurrency against `actividadAnterior`.
 * Never switches a lot's kind (trigger `trg_partida_validar_actividad` also enforces this).
 */
export async function updateActividadPartida(tx: Prisma.TransactionClient, input: CorregirActividadInput): Promise<boolean> {
  try {
    const result = await tx.partida.updateMany({
      where: {
        id: input.id,
        tenantId: input.tenantId,
        actividadDeclarada: new Prisma.Decimal(input.actividadAnterior),
      },
      data: {
        actividadDeclarada: new Prisma.Decimal(input.actividadNueva),
      },
    });
    return result.count === 1;
  } catch (e) {
    mapPartidaActividadDbError(e, { actividad: "actividadDeclaradaNueva" });
  }
}

// Reanálisis de partida (openspec/specs/reanalisis-partida/spec.md):
// append-only rows; the DB trigger moves partida.fecha_vencimiento_vigente
// and re-checks INV-S22 (droga, saldo, date, DT vigente).

export interface NuevoReanalisisInput {
  tenantId: string;
  partidaId: string;
  /** YYYY-MM-DD. */
  fechaReanalisis: string;
  motivo: string | null;
  respaldo: string | null;
  /** The DT vigente registering it -- the session's own usuario, verified by its password in the same request. */
  registradoPorId: string;
}

export async function insertReanalisis(tx: Prisma.TransactionClient, input: NuevoReanalisisInput): Promise<{ id: string; fechaVencimientoAnterior: string }> {
  // fecha_vencimiento_anterior is NOT NULL but set by the BEFORE INSERT trigger from the partida: this placeholder is
  // always overwritten, and the returned row carries the trigger's value.
  const row = await tx.reanalisisPartida.create({
    data: {
      tenantId: input.tenantId,
      partidaId: input.partidaId,
      fechaReanalisis: new Date(`${input.fechaReanalisis}T00:00:00Z`),
      fechaVencimientoAnterior: new Date(`${input.fechaReanalisis}T00:00:00Z`),
      motivo: input.motivo,
      respaldo: input.respaldo,
      registradoPorId: input.registradoPorId,
    },
    select: { id: true, fechaVencimientoAnterior: true },
  });
  return { id: row.id, fechaVencimientoAnterior: row.fechaVencimientoAnterior.toISOString().slice(0, 10) };
}

export interface ReanalisisItem {
  id: string;
  fechaReanalisis: Date;
  fechaVencimientoAnterior: Date;
  motivo: string | null;
  respaldo: string | null;
  registradoPorNombre: string;
  registradoPorApellido: string;
  registradoEn: Date;
}

/** Every reanálisis of `partidaId`, newest first (a partida has a handful at most: no pagination). */
export async function listReanalisisDePartida(tx: Prisma.TransactionClient, tenantId: string, partidaId: string): Promise<ReanalisisItem[]> {
  const rows = await tx.$queryRaw<
    {
      id: string;
      fecha_reanalisis: Date;
      fecha_vencimiento_anterior: Date;
      motivo: string | null;
      respaldo: string | null;
      nombre: string;
      apellido: string;
      registrado_en: Date;
    }[]
  >`
    SELECT r.id, r.fecha_reanalisis, r.fecha_vencimiento_anterior, r.motivo, r.respaldo, u.nombre, u.apellido, r.registrado_en
    FROM fsj.reanalisis_partida r
    JOIN fsj.usuario u ON u.tenant_id = r.tenant_id AND u.id = r.registrado_por_id
    WHERE r.tenant_id = ${tenantId}::uuid AND r.partida_id = ${partidaId}::uuid
    ORDER BY r.registrado_en DESC, r.id DESC
  `;
  return rows.map((r) => ({
    id: r.id,
    fechaReanalisis: r.fecha_reanalisis,
    fechaVencimientoAnterior: r.fecha_vencimiento_anterior,
    motivo: r.motivo,
    respaldo: r.respaldo,
    registradoPorNombre: r.nombre,
    registradoPorApellido: r.apellido,
    registradoEn: r.registrado_en,
  }));
}
