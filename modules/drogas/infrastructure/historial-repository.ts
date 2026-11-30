/**
 * Prisma-backed reads for the droga "Historial" (openspec/specs/historial-droga/spec.md). Health-adjacent data
 * (Ley 25.326): never log paciente fields or free text. Uses raw SQL because `schema.prisma` declares dropped receta
 * columns; `EGRESO_PREPARACION` (confirmed preparaciones only) is the exact consumption source, and `partidaIds` is
 * validated against the droga's own partidas before reaching SQL.
 */
import type { Prisma } from "@/generated/prisma/client";
import { ETIQUETA_ELABORADO_EN_FARMACIA, ETIQUETA_SIN_PROVEEDOR } from "@/shared/labels/enum-labels";
import { calcularPaginacion, filtrarPartidasDeLaDroga } from "../domain/historial";
import type {
  AccesoHistorialDroga,
  DrogaHistorial,
  HistorialDrogaCruda,
  PacienteRecetaCrudo,
  PartidaConsumidaCruda,
  PartidaOpcion,
  RecetaConsumoCruda,
} from "../domain/historial";

export type BloquesHistorialDroga = Pick<AccesoHistorialDroga, "pacientes">;

export async function readDroga(tx: Prisma.TransactionClient, tenantId: string, drogaId: string): Promise<DrogaHistorial | null> {
  const row = await tx.droga.findUnique({
    where: { id: drogaId, tenantId },
    select: { id: true, nombre: true, fechaBaja: true, unidadBaseId: true, unidadBase: { select: { simbolo: true } } },
  });
  if (!row) return null;
  return { id: row.id, nombre: row.nombre, fechaBaja: row.fechaBaja, unidadBaseId: row.unidadBaseId, unidadBaseSimbolo: row.unidadBase.simbolo };
}

export async function readPartidasConConsumo(tx: Prisma.TransactionClient, tenantId: string, drogaId: string): Promise<PartidaOpcion[]> {
  const rows = await tx.$queryRaw<{ id: string; lote: string; fecha_vencimiento: Date | null; proveedor: string }[]>`
    SELECT p.id, p.lote, p.fecha_vencimiento, coalesce(pv.razon_social, CASE WHEN p.origen = 'ELABORACION_PROPIA' THEN ${ETIQUETA_ELABORADO_EN_FARMACIA} ELSE ${ETIQUETA_SIN_PROVEEDOR} END) AS proveedor
    FROM fsj.partida p
    LEFT JOIN fsj.proveedor pv ON pv.tenant_id = ${tenantId}::uuid AND pv.id = p.proveedor_id
    WHERE p.tenant_id = ${tenantId}::uuid
      AND p.droga_id = ${drogaId}::uuid
      AND EXISTS (
        SELECT 1
        FROM fsj.movimiento_stock m
        WHERE m.tenant_id = ${tenantId}::uuid AND m.partida_id = p.id AND m.tipo = 'EGRESO_PREPARACION'
      )
    ORDER BY p.fecha_ingreso DESC, p.id DESC
  `;
  return rows.map((r) => ({ id: r.id, lote: r.lote, proveedor: r.proveedor, fechaVencimiento: r.fecha_vencimiento }));
}

export async function countRecetas(
  tx: Prisma.TransactionClient,
  tenantId: string,
  drogaId: string,
  partidaIds: readonly string[],
): Promise<{ totalRecetas: number; totalFiltradas: number }> {
  const ids = [...partidaIds];
  const rows = await tx.$queryRaw<{ total_recetas: number; total_filtradas: number }[]>`
    SELECT
      count(*)::int AS total_recetas,
      (count(*) FILTER (WHERE cardinality(${ids}::uuid[]) = 0 OR g.coincide))::int AS total_filtradas
    FROM (
      SELECT ir.receta_id, bool_or(m.partida_id = ANY(${ids}::uuid[])) AS coincide
      FROM fsj.partida p
      JOIN fsj.movimiento_stock m ON m.tenant_id = ${tenantId}::uuid AND m.partida_id = p.id AND m.tipo = 'EGRESO_PREPARACION'
      JOIN fsj.preparacion pr ON pr.tenant_id = ${tenantId}::uuid AND pr.id = m.preparacion_id
      JOIN fsj.item_receta ir ON ir.tenant_id = ${tenantId}::uuid AND ir.id = pr.item_receta_id
      WHERE p.tenant_id = ${tenantId}::uuid AND p.droga_id = ${drogaId}::uuid
      GROUP BY ir.receta_id
    ) g
  `;
  const r = rows[0];
  return { totalRecetas: r?.total_recetas ?? 0, totalFiltradas: r?.total_filtradas ?? 0 };
}

/** `consumido` sums all EGRESO_PREPARACION for the droga (untrimmed by the partida filter); `page` must already be clamped. */
export async function readRecetasPagina(
  tx: Prisma.TransactionClient,
  tenantId: string,
  drogaId: string,
  partidaIds: readonly string[],
  page: number,
  pageSize: number,
): Promise<RecetaConsumoCruda[]> {
  const ids = [...partidaIds];
  const offset = (page - 1) * pageSize;
  const rows = await tx.$queryRaw<
    {
      id: string;
      numero_interno: string;
      estado: string;
      consumido: string;
      preparada_en: Date | null;
      medico_apellido: string;
      medico_nombre: string;
    }[]
  >`
    SELECT
      r.id,
      r.numero_interno::text AS numero_interno,
      r.estado::text AS estado,
      x.consumido::text AS consumido,
      x.preparada_en,
      me.apellido AS medico_apellido,
      me.nombre AS medico_nombre
    FROM (
      SELECT ir.receta_id, sum(m.cantidad) AS consumido, max(pr.confirmada_en) AS preparada_en
      FROM fsj.partida p
      JOIN fsj.movimiento_stock m ON m.tenant_id = ${tenantId}::uuid AND m.partida_id = p.id AND m.tipo = 'EGRESO_PREPARACION'
      JOIN fsj.preparacion pr ON pr.tenant_id = ${tenantId}::uuid AND pr.id = m.preparacion_id
      JOIN fsj.item_receta ir ON ir.tenant_id = ${tenantId}::uuid AND ir.id = pr.item_receta_id
      WHERE p.tenant_id = ${tenantId}::uuid AND p.droga_id = ${drogaId}::uuid
      GROUP BY ir.receta_id
      HAVING cardinality(${ids}::uuid[]) = 0 OR bool_or(m.partida_id = ANY(${ids}::uuid[]))
    ) x
    JOIN fsj.receta r ON r.tenant_id = ${tenantId}::uuid AND r.id = x.receta_id
    JOIN fsj.medico me ON me.tenant_id = ${tenantId}::uuid AND me.id = r.medico_id
    ORDER BY x.preparada_en DESC NULLS LAST, r.numero_interno DESC
    LIMIT ${pageSize}::int OFFSET ${offset}::int
  `;
  return rows.map((r) => ({
    id: r.id,
    numeroInterno: r.numero_interno,
    estado: r.estado,
    preparadaEn: r.preparada_en,
    consumido: r.consumido,
    medicoApellido: r.medico_apellido,
    medicoNombre: r.medico_nombre,
  }));
}

/** Deliberately omits the partida filter: an expanded receta always shows every partida it consumed. */
export async function readPartidasConsumidas(tx: Prisma.TransactionClient, tenantId: string, drogaId: string, recetaIds: string[]): Promise<PartidaConsumidaCruda[]> {
  const rows = await tx.$queryRaw<
    { receta_id: string; partida_id: string; lote: string; fecha_vencimiento: Date | null; proveedor: string; cantidad: string }[]
  >`
    SELECT
      ir.receta_id,
      p.id AS partida_id,
      p.lote,
      p.fecha_vencimiento,
      coalesce(pv.razon_social, CASE WHEN p.origen = 'ELABORACION_PROPIA' THEN ${ETIQUETA_ELABORADO_EN_FARMACIA} ELSE ${ETIQUETA_SIN_PROVEEDOR} END) AS proveedor,
      sum(m.cantidad)::text AS cantidad
    FROM fsj.partida p
    JOIN fsj.movimiento_stock m ON m.tenant_id = ${tenantId}::uuid AND m.partida_id = p.id AND m.tipo = 'EGRESO_PREPARACION'
    JOIN fsj.preparacion pr ON pr.tenant_id = ${tenantId}::uuid AND pr.id = m.preparacion_id
    JOIN fsj.item_receta ir ON ir.tenant_id = ${tenantId}::uuid AND ir.id = pr.item_receta_id AND ir.receta_id = ANY(${recetaIds}::uuid[])
    LEFT JOIN fsj.proveedor pv ON pv.tenant_id = ${tenantId}::uuid AND pv.id = p.proveedor_id
    WHERE p.tenant_id = ${tenantId}::uuid AND p.droga_id = ${drogaId}::uuid
    GROUP BY ir.receta_id, p.id, p.lote, p.fecha_vencimiento, p.fecha_ingreso, pv.razon_social
    ORDER BY ir.receta_id, p.fecha_ingreso DESC, p.id DESC
  `;
  return rows.map((r) => ({
    recetaId: r.receta_id,
    partidaId: r.partida_id,
    lote: r.lote,
    proveedor: r.proveedor,
    fechaVencimiento: r.fecha_vencimiento,
    cantidad: r.cantidad,
  }));
}

/** Read ONLY when `pacientes.gestionar` is granted. */
export async function readPacientes(tx: Prisma.TransactionClient, tenantId: string, recetaIds: string[]): Promise<PacienteRecetaCrudo[]> {
  const rows = await tx.$queryRaw<{ receta_id: string; apellido: string; nombre: string }[]>`
    SELECT r.id AS receta_id, pa.apellido, pa.nombre
    FROM fsj.receta r
    JOIN fsj.paciente pa ON pa.tenant_id = ${tenantId}::uuid AND pa.id = r.paciente_id
    WHERE r.tenant_id = ${tenantId}::uuid AND r.id = ANY(${recetaIds}::uuid[])
  `;
  return rows.map((r) => ({ recetaId: r.receta_id, apellido: r.apellido, nombre: r.nombre }));
}

export async function getHistorialDrogaCruda(
  tx: Prisma.TransactionClient,
  tenantId: string,
  drogaId: string,
  page: number,
  pageSize: number,
  bloques: BloquesHistorialDroga,
  partidaIdsSolicitados: readonly string[] = [],
): Promise<HistorialDrogaCruda | null> {
  const droga = await readDroga(tx, tenantId, drogaId);
  if (!droga) return null;

  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { zonaHoraria: true } });
  const partidasDisponibles = await readPartidasConConsumo(tx, tenantId, drogaId);
  // Trust boundary: ignore any requested partida id not belonging to this droga.
  const partidaIds = filtrarPartidasDeLaDroga(partidaIdsSolicitados, partidasDisponibles);

  // No consumed partidas means no recetas; skip the remaining queries.
  const { totalRecetas, totalFiltradas } = partidasDisponibles.length === 0 ? { totalRecetas: 0, totalFiltradas: 0 } : await countRecetas(tx, tenantId, drogaId, partidaIds);
  const paginacion = calcularPaginacion(totalFiltradas, page, pageSize);

  const recetas = totalFiltradas === 0 ? [] : await readRecetasPagina(tx, tenantId, drogaId, partidaIds, paginacion.page, pageSize);
  const recetaIds = recetas.map((r) => r.id);
  const partidasConsumidas = recetaIds.length > 0 ? await readPartidasConsumidas(tx, tenantId, drogaId, recetaIds) : [];
  const pacientes = bloques.pacientes && recetaIds.length > 0 ? await readPacientes(tx, tenantId, recetaIds) : [];

  return {
    droga,
    zonaHoraria: tenant.zonaHoraria,
    partidasDisponibles,
    partidaIds,
    totalRecetas,
    totalFiltradas,
    page: paginacion.page,
    recetas,
    pacientes,
    partidasConsumidas,
  };
}
