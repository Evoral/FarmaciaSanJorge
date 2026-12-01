import { Prisma } from "@/generated/prisma/client";
import type { EstadoPreparacion } from "@/generated/prisma/enums";
import { rangoDeJornadas } from "@/shared/time/jornada";
import {
  condicionesRecetaSql,
  resolverPersonas,
  whereReceta,
  zonaHorariaTenant,
  type FiltroRecetaPreparaciones,
  type PersonasDelFiltro,
} from "./filtro-receta-sql";

export interface PreparacionListItem {
  id: string;
  estado: EstadoPreparacion;
  fichaTecnicaId: string;
  iniciadaEn: Date;
  confirmadaEn: Date | null;
  itemDescripcion: string | null;
  formaFarmaceutica: string;
  recetaId: string;
  recetaNumeroInterno: string;
  pacienteNombre: string;
  pacienteApellido: string;
  etiqueta: { impresa: boolean } | null;
}

export interface ListPreparacionesFilter extends FiltroRecetaPreparaciones {
  tenantId: string;
  estado?: EstadoPreparacion;
  numeroInterno?: string;
  desde?: string;
  hasta?: string;
  sinEtiquetaImpresa?: boolean;
  page: number;
  pageSize: number;
}

export type FiltroComunPreparaciones = Omit<ListPreparacionesFilter, "estado" | "sinEtiquetaImpresa" | "page" | "pageSize"> & PersonasDelFiltro;

function whereComun(filter: FiltroComunPreparaciones, zonaHoraria: string): Prisma.PreparacionWhereInput {
  const where: Prisma.PreparacionWhereInput = { tenantId: filter.tenantId };
  const receta = whereReceta(filter, zonaHoraria);
  if (receta) where.fichaTecnica = { itemReceta: { receta } };
  if (filter.desde || filter.hasta) {
    const { desde, hastaExclusivo } = rangoDeJornadas(filter.desde, filter.hasta, zonaHoraria);
    where.iniciadaEn = { ...(desde ? { gte: desde } : {}), ...(hastaExclusivo ? { lt: hastaExclusivo } : {}) };
  }
  return where;
}

const SIN_ETIQUETA_IMPRESA: Prisma.PreparacionWhereInput = { OR: [{ etiqueta: { is: null } }, { etiqueta: { is: { impresa: false } } }] };

/** Confirmadas also includes INICIADA preparaciones holding a stock reserva (openspec/specs/reserva-stock-preparacion/spec.md R26). */
async function wherePestana(
  tx: Prisma.TransactionClient,
  tenantId: string,
  comun: Prisma.PreparacionWhereInput,
  estado: EstadoPreparacion,
  sinEtiquetaImpresa: boolean,
): Promise<Prisma.PreparacionWhereInput> {
  if (estado !== "CONFIRMADA") return { AND: [comun, { estado }] };
  const reservadas = await tx.reservaStock.findMany({ where: { tenantId }, distinct: ["preparacionId"], select: { preparacionId: true } });
  const estadoWhere: Prisma.PreparacionWhereInput = { OR: [{ estado }, { estado: "INICIADA", id: { in: reservadas.map((r) => r.preparacionId) } }] };
  return sinEtiquetaImpresa ? { AND: [comun, estadoWhere, SIN_ETIQUETA_IMPRESA] } : { AND: [comun, estadoWhere] };
}

export async function listPreparaciones(
  tx: Prisma.TransactionClient,
  filter: ListPreparacionesFilter,
): Promise<{ items: PreparacionListItem[]; total: number; zonaHoraria: string }> {
  const zonaHoraria = await zonaHorariaTenant(tx, filter.tenantId);
  const comun = whereComun({ ...filter, ...(await resolverPersonas(tx, filter.tenantId, filter)) }, zonaHoraria);
  const where = filter.estado ? await wherePestana(tx, filter.tenantId, comun, filter.estado, filter.sinEtiquetaImpresa ?? false) : comun;
  const skip = (filter.page - 1) * filter.pageSize;

  const total = await tx.preparacion.count({ where });
  const rows = await tx.preparacion.findMany({
    where,
    orderBy: [{ iniciadaEn: "desc" }],
    skip,
    take: filter.pageSize,
    select: {
      id: true,
      estado: true,
      fichaTecnicaId: true,
      iniciadaEn: true,
      confirmadaEn: true,
      etiqueta: { select: { impresa: true } },
      fichaTecnica: {
        select: {
          itemReceta: {
            select: {
              descripcion: true,
              formaFarmaceutica: true,
              receta: { select: { id: true, numeroInterno: true, paciente: { select: { nombre: true, apellido: true } } } },
            },
          },
        },
      },
    },
  });

  return {
    total,
    zonaHoraria,
    items: rows.map((r) => ({
      id: r.id,
      estado: r.estado,
      fichaTecnicaId: r.fichaTecnicaId,
      iniciadaEn: r.iniciadaEn,
      confirmadaEn: r.confirmadaEn,
      itemDescripcion: r.fichaTecnica.itemReceta.descripcion,
      formaFarmaceutica: r.fichaTecnica.itemReceta.formaFarmaceutica,
      recetaId: r.fichaTecnica.itemReceta.receta.id,
      recetaNumeroInterno: r.fichaTecnica.itemReceta.receta.numeroInterno.toString(),
      pacienteNombre: r.fichaTecnica.itemReceta.receta.paciente.nombre,
      pacienteApellido: r.fichaTecnica.itemReceta.receta.paciente.apellido,
      etiqueta: r.etiqueta ? { impresa: r.etiqueta.impresa } : null,
    })),
  };
}

// ============================================================================
// En curso: recetas taken by the lab that still have ítems to confirm
// ============================================================================

export interface RecetaEnCursoFila {
  recetaId: string;
  recetaNumeroInterno: string;
  pacienteNombre: string;
  pacienteApellido: string;
  /** "Apellido, Nombre". */
  tomadaPorNombre: string;
  tomadaEn: Date;
  totalItems: number;
  itemsConfirmados: number;
  /** Every ítem of the receta, in load order (same order as the Pendientes list). */
  items: ItemEnCurso[];
}

export interface ItemEnCurso {
  itemDescripcion: string | null;
  formaFarmaceutica: string;
}

export interface ListRecetasEnCursoFilter extends FiltroRecetaPreparaciones, PersonasDelFiltro {
  tenantId: string;
  /** Nº interno de la receta (digits). */
  numeroInterno?: string;
  /** `YYYY-MM-DD` on `tomada_en`, as the tenant's calendar day (inclusive). */
  desde?: string;
  hasta?: string;
  page: number;
  pageSize: number;
}

/** One row of `listRecetasEnCursoSql`: every page column is NULL on the single row of an empty page. */
export interface ListRecetasEnCursoRow {
  total: number;
  zona_horaria: string;
  receta_id: string | null;
  receta_numero_interno: string | null;
  paciente_nombre: string | null;
  paciente_apellido: string | null;
  tomada_por_nombre: string | null;
  tomada_por_apellido: string | null;
  tomada_en: Date | null;
  total_items: number | null;
  items_confirmados: number | null;
  items: ItemEnCurso[] | null;
}

/** En curso tab SQL: taken recetas with at least one item neither CONFIRMADA nor reserved (matches `idx_receta_tenant_tomada_en_curso`), oldest toma first. */
export function listRecetasEnCursoSql(filter: ListRecetasEnCursoFilter): Prisma.Sql {
  const numero = filter.numeroInterno?.replace(/\D/g, "") || null;
  const desde = filter.desde ?? null;
  const hasta = filter.hasta ?? null;
  const skip = (filter.page - 1) * filter.pageSize;

  return Prisma.sql`
    WITH filtradas AS (
      SELECT
        r.id AS receta_id,
        r.numero_interno,
        r.tomada_en,
        pa.nombre AS paciente_nombre,
        pa.apellido AS paciente_apellido,
        u.nombre AS tomada_por_nombre,
        u.apellido AS tomada_por_apellido,
        avance.total_items,
        avance.items_confirmados,
        avance.items
      FROM fsj.receta r
      JOIN fsj.tenant tn ON tn.id = r.tenant_id
      JOIN fsj.paciente pa ON pa.tenant_id = r.tenant_id AND pa.id = r.paciente_id
      JOIN fsj.usuario u ON u.tenant_id = r.tenant_id AND u.id = r.tomada_por_id
      CROSS JOIN LATERAL (
        SELECT
          count(*)::int AS total_items,
          (count(*) FILTER (
            WHERE EXISTS (
              SELECT 1 FROM fsj.preparacion p
              WHERE p.tenant_id = ir.tenant_id AND p.item_receta_id = ir.id AND p.estado = 'CONFIRMADA'
            )
          ))::int AS items_confirmados,
          (count(*) FILTER (
            WHERE EXISTS (
              SELECT 1 FROM fsj.preparacion p
              WHERE p.tenant_id = ir.tenant_id AND p.item_receta_id = ir.id
                AND (
                  p.estado = 'CONFIRMADA'
                  OR (p.estado = 'INICIADA' AND EXISTS (SELECT 1 FROM fsj.reserva_stock rs WHERE rs.tenant_id = p.tenant_id AND rs.preparacion_id = p.id))
                )
            )
          ))::int AS items_preparados,
          json_agg(
            json_build_object('itemDescripcion', ir.descripcion, 'formaFarmaceutica', ir.forma_farmaceutica::text)
            ORDER BY ir.ctid
          ) AS items
        FROM fsj.item_receta ir
        WHERE ir.tenant_id = r.tenant_id AND ir.receta_id = r.id
      ) avance
      WHERE r.tenant_id = ${filter.tenantId}::uuid
        AND r.tomada_por_id IS NOT NULL
        AND r.estado IN ('PENDIENTE_PREPARACION', 'EN_PREPARACION')
        AND avance.items_preparados < avance.total_items
        AND (${numero}::bigint IS NULL OR r.numero_interno = ${numero}::bigint)
        AND (${desde}::date IS NULL OR fsj.jornada_de(r.tomada_en, tn.zona_horaria) >= ${desde}::date)
        AND (${hasta}::date IS NULL OR fsj.jornada_de(r.tomada_en, tn.zona_horaria) <= ${hasta}::date)
        ${condicionesRecetaSql(filter)}
    )
    SELECT
      t.total,
      t.zona_horaria,
      f.receta_id,
      f.numero_interno::text AS receta_numero_interno,
      f.paciente_nombre,
      f.paciente_apellido,
      f.tomada_por_nombre,
      f.tomada_por_apellido,
      f.tomada_en,
      f.total_items,
      f.items_confirmados,
      f.items
    FROM (
      SELECT
        (SELECT count(*)::int FROM filtradas) AS total,
        (SELECT zona_horaria FROM fsj.tenant WHERE id = ${filter.tenantId}::uuid) AS zona_horaria
    ) t
    LEFT JOIN LATERAL (
      SELECT *
      FROM filtradas
      ORDER BY tomada_en ASC, numero_interno ASC
      LIMIT ${filter.pageSize}::int OFFSET ${skip}::int
    ) f ON true
  `;
}

export async function listRecetasEnCurso(
  tx: Prisma.TransactionClient,
  filter: ListRecetasEnCursoFilter,
): Promise<{ items: RecetaEnCursoFila[]; total: number; zonaHoraria: string }> {
  const rows = await tx.$queryRaw<ListRecetasEnCursoRow[]>(listRecetasEnCursoSql({ ...filter, ...(await resolverPersonas(tx, filter.tenantId, filter)) }));
  if (!rows[0]) throw new Error(`listRecetasEnCurso: no row for tenant ${filter.tenantId}`);

  return {
    total: rows[0].total,
    zonaHoraria: rows[0].zona_horaria,
    items: rows
      .filter((row) => row.receta_id !== null)
      .map((row) => ({
        recetaId: row.receta_id!,
        recetaNumeroInterno: row.receta_numero_interno!,
        pacienteNombre: row.paciente_nombre!,
        pacienteApellido: row.paciente_apellido!,
        tomadaPorNombre: `${row.tomada_por_apellido!}, ${row.tomada_por_nombre!}`,
        tomadaEn: row.tomada_en!,
        totalItems: row.total_items!,
        itemsConfirmados: row.items_confirmados!,
        items: row.items!,
      })),
  };
}
