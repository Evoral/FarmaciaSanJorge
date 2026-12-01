import { Prisma } from "@/generated/prisma/client";
import { ordenarComponentes } from "@/modules/elaboracion/domain/orden-componentes";
import type { ModoExpresion } from "@/modules/recetas/domain/receta";
import { simboloParaMostrar } from "@/modules/elaboracion/domain/concentracion";
import { condicionesRecetaSql, resolverPersonas, type FiltroRecetaPreparaciones, type PersonasDelFiltro } from "./filtro-receta-sql";

/** An ítem still needs a preparación when no version has an INICIADA or CONFIRMADA preparación (`item_receta_id` is trigger-copied). */
const ITEM_SIN_PREPARACION_ACTIVA = Prisma.sql`
  NOT EXISTS (
    SELECT 1
    FROM fsj.preparacion p
    WHERE p.tenant_id = ir.tenant_id AND p.item_receta_id = ir.id AND p.estado IN ('INICIADA', 'CONFIRMADA')
  )
`;

export interface RecetaPendienteFila {
  recetaId: string;
  recetaNumeroInterno: string;
  recetaFechaIngreso: Date;
  pacienteNombre: string;
  pacienteApellido: string;
}

export interface ListRecetasPendientesFilter extends FiltroRecetaPreparaciones, PersonasDelFiltro {
  tenantId: string;
  numeroInterno?: string;
  desde?: string;
  hasta?: string;
  page: number;
  pageSize: number;
}

export interface ListRecetasPendientesRow {
  total: number;
  zona_horaria: string;
  receta_id: string | null;
  receta_numero_interno: string | null;
  receta_fecha_ingreso: Date | null;
  paciente_nombre: string | null;
  paciente_apellido: string | null;
}

/** Pendientes tab SQL: untaken recetas with at least one pending ítem, oldest first (`fecha_ingreso`, `numero_interno`). */
export function listRecetasPendientesSql(filter: ListRecetasPendientesFilter): Prisma.Sql {
  const numero = filter.numeroInterno?.replace(/\D/g, "") || null;
  const desde = filter.desde ?? null;
  const hasta = filter.hasta ?? null;
  const skip = (filter.page - 1) * filter.pageSize;

  return Prisma.sql`
    WITH filtradas AS (
      SELECT
        r.id AS receta_id,
        r.numero_interno,
        r.fecha_ingreso,
        pa.nombre AS paciente_nombre,
        pa.apellido AS paciente_apellido
      FROM fsj.receta r
      JOIN fsj.tenant tn ON tn.id = r.tenant_id
      JOIN fsj.paciente pa ON pa.tenant_id = r.tenant_id AND pa.id = r.paciente_id
      WHERE r.tenant_id = ${filter.tenantId}::uuid
        AND r.estado IN ('PENDIENTE_PREPARACION', 'EN_PREPARACION')
        AND r.tomada_por_id IS NULL
        AND (${numero}::bigint IS NULL OR r.numero_interno = ${numero}::bigint)
        AND (${desde}::date IS NULL OR fsj.jornada_de(r.fecha_ingreso, tn.zona_horaria) >= ${desde}::date)
        AND (${hasta}::date IS NULL OR fsj.jornada_de(r.fecha_ingreso, tn.zona_horaria) <= ${hasta}::date)
        ${condicionesRecetaSql(filter)}
        AND EXISTS (
          SELECT 1
          FROM fsj.item_receta ir
          WHERE ir.tenant_id = r.tenant_id AND ir.receta_id = r.id AND ${ITEM_SIN_PREPARACION_ACTIVA}
        )
    )
    SELECT
      t.total,
      t.zona_horaria,
      f.receta_id,
      f.numero_interno::text AS receta_numero_interno,
      f.fecha_ingreso AS receta_fecha_ingreso,
      f.paciente_nombre,
      f.paciente_apellido
    FROM (
      SELECT
        (SELECT count(*)::int FROM filtradas) AS total,
        (SELECT zona_horaria FROM fsj.tenant WHERE id = ${filter.tenantId}::uuid) AS zona_horaria
    ) t
    LEFT JOIN LATERAL (
      SELECT *
      FROM filtradas
      ORDER BY fecha_ingreso ASC, numero_interno ASC
      LIMIT ${filter.pageSize}::int OFFSET ${skip}::int
    ) f ON true
  `;
}

export async function listRecetasPendientes(
  tx: Prisma.TransactionClient,
  filter: ListRecetasPendientesFilter,
): Promise<{ items: RecetaPendienteFila[]; total: number; zonaHoraria: string }> {
  const rows = await tx.$queryRaw<ListRecetasPendientesRow[]>(listRecetasPendientesSql({ ...filter, ...(await resolverPersonas(tx, filter.tenantId, filter)) }));
  if (!rows[0]) throw new Error(`listRecetasPendientes: no row for tenant ${filter.tenantId}`);

  return {
    total: rows[0].total,
    zonaHoraria: rows[0].zona_horaria,
    items: rows
      .filter((row) => row.receta_id !== null)
      .map((row) => ({
        recetaId: row.receta_id!,
        recetaNumeroInterno: row.receta_numero_interno!,
        recetaFechaIngreso: row.receta_fecha_ingreso!,
        pacienteNombre: row.paciente_nombre!,
        pacienteApellido: row.paciente_apellido!,
      })),
  };
}

export interface ItemPendienteFila {
  recetaId: string;
  itemRecetaId: string;
  itemDescripcion: string | null;
  formaFarmaceutica: string;
  cantidadUnidades: number;
  cantidadTotal: string | null;
  unidadTotalSimbolo: string | null;
  posologia: string | null;
  duracionTratamientoDias: number | null;
  posicion: number;
  totalItems: number;
}

export interface ListItemsPendientesRow {
  receta_id: string;
  item_receta_id: string;
  item_descripcion: string | null;
  forma_farmaceutica: string;
  cantidad_unidades: number;
  cantidad_total: string | null;
  unidad_total_simbolo: string | null;
  posologia: string | null;
  duracion_tratamiento_dias: number | null;
  posicion: number;
  total_items: number;
}

/**
 * Orders by `ctid` to deterministically match the receta detail page's heap scan order (`item_receta` has no order column);
 * position is computed over all ítems of the receta.
 */
export function listItemsPendientesDeRecetasSql(tenantId: string, recetaIds: string[]): Prisma.Sql {
  return Prisma.sql`
    WITH items AS (
      SELECT
        ir.id,
        ir.tenant_id,
        ir.receta_id,
        ir.descripcion,
        ir.forma_farmaceutica,
        ir.cantidad_unidades,
        ir.cantidad_total,
        ir.unidad_total_id,
        ir.posologia,
        ir.duracion_tratamiento_dias,
        row_number() OVER (PARTITION BY ir.receta_id ORDER BY ir.ctid)::int AS posicion,
        count(*) OVER (PARTITION BY ir.receta_id)::int AS total_items
      FROM fsj.item_receta ir
      WHERE ir.tenant_id = ${tenantId}::uuid AND ir.receta_id = ANY(${recetaIds}::uuid[])
    )
    SELECT
      ir.receta_id,
      ir.id AS item_receta_id,
      ir.descripcion AS item_descripcion,
      ir.forma_farmaceutica::text AS forma_farmaceutica,
      ir.cantidad_unidades,
      ir.cantidad_total::text AS cantidad_total,
      ut.simbolo AS unidad_total_simbolo,
      ir.posologia,
      ir.duracion_tratamiento_dias,
      ir.posicion,
      ir.total_items
    FROM items ir
    LEFT JOIN fsj.unidad_medida ut ON ut.id = ir.unidad_total_id
    WHERE ${ITEM_SIN_PREPARACION_ACTIVA}
    ORDER BY ir.receta_id, ir.posicion ASC
  `;
}

export async function listItemsPendientesDeRecetas(
  tx: Prisma.TransactionClient,
  tenantId: string,
  recetaIds: string[],
): Promise<Map<string, ItemPendienteFila[]>> {
  const porReceta = new Map<string, ItemPendienteFila[]>();
  if (recetaIds.length === 0) return porReceta;
  const rows = await tx.$queryRaw<ListItemsPendientesRow[]>(listItemsPendientesDeRecetasSql(tenantId, recetaIds));
  for (const row of rows) {
    const items = porReceta.get(row.receta_id) ?? [];
    items.push({
      recetaId: row.receta_id,
      itemRecetaId: row.item_receta_id,
      itemDescripcion: row.item_descripcion,
      formaFarmaceutica: row.forma_farmaceutica,
      cantidadUnidades: row.cantidad_unidades,
      cantidadTotal: row.cantidad_total,
      unidadTotalSimbolo: row.unidad_total_simbolo,
      posologia: row.posologia,
      duracionTratamientoDias: row.duracion_tratamiento_dias,
      posicion: row.posicion,
      totalItems: row.total_items,
    });
    porReceta.set(row.receta_id, items);
  }
  return porReceta;
}

export interface ComponenteDePendiente {
  id: string;
  drogaNombre: string;
  sinonimo: string | null;
  cantidad: string | null;
  unidadMedidaSimbolo: string;
  modoExpresion: ModoExpresion;
  esPrincipioActivo: boolean;
  posicion: number | null;
}

export interface ListComponentesDePendientesRow {
  item_receta_id: string;
  id: string;
  droga_nombre: string;
  sinonimo: string | null;
  cantidad: string | null;
  unidad_medida_simbolo: string;
  unidad_referencia_simbolo: string | null;
  modo_expresion: ModoExpresion;
  es_principio_activo: boolean;
  posicion: number | null;
}

export function listComponentesDePendientesSql(tenantId: string, itemIds: string[]): Prisma.Sql {
  return Prisma.sql`
    SELECT
      c.item_receta_id,
      c.id,
      d.nombre AS droga_nombre,
      da.texto AS sinonimo,
      c.cantidad::text AS cantidad,
      um.simbolo AS unidad_medida_simbolo,
      ur.simbolo AS unidad_referencia_simbolo,
      c.modo_expresion::text AS modo_expresion,
      c.es_principio_activo,
      c.posicion
    FROM fsj.componente_item_receta c
    JOIN fsj.droga d ON d.tenant_id = c.tenant_id AND d.id = c.droga_id
    LEFT JOIN fsj.droga_alias da ON da.tenant_id = c.tenant_id AND da.id = c.droga_alias_id
    JOIN fsj.unidad_medida um ON um.id = c.unidad_medida_id
    LEFT JOIN fsj.unidad_medida ur ON ur.id = c.unidad_referencia_id
    WHERE c.tenant_id = ${tenantId}::uuid AND c.item_receta_id = ANY(${itemIds}::uuid[])
  `;
}

/** Componentes by ítem id, each ítem's in `ordenarComponentes` order; an ítem without componentes is absent from the map. No query for an empty page. */
export async function listComponentesDePendientes(
  tx: Prisma.TransactionClient,
  tenantId: string,
  itemIds: string[],
): Promise<Map<string, ComponenteDePendiente[]>> {
  const porItem = new Map<string, ComponenteDePendiente[]>();
  if (itemIds.length === 0) return porItem;
  const rows = await tx.$queryRaw<ListComponentesDePendientesRow[]>(listComponentesDePendientesSql(tenantId, itemIds));
  for (const row of rows) {
    const componentes = porItem.get(row.item_receta_id) ?? [];
    componentes.push({
      id: row.id,
      drogaNombre: row.droga_nombre,
      sinonimo: row.sinonimo,
      cantidad: row.cantidad,
      unidadMedidaSimbolo: simboloParaMostrar(row.modo_expresion, row.unidad_medida_simbolo, row.unidad_referencia_simbolo),
      modoExpresion: row.modo_expresion,
      esPrincipioActivo: row.es_principio_activo,
      posicion: row.posicion,
    });
    porItem.set(row.item_receta_id, componentes);
  }
  for (const [itemId, componentes] of porItem) porItem.set(itemId, ordenarComponentes(componentes));
  return porItem;
}
