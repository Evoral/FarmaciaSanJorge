import { Prisma } from "@/generated/prisma/client";

export interface CumplimientoItem {
  fecha: string;
  fechaFirma: Date;
  /**
   * Computed in SQL using `tenant.zona_horaria` (not JS `jornadaDe`, which defaults to `America/Argentina/Mendoza`)
   * so it matches `fsj.cierre_diario_calcular_fuera_de_termino` for any tenant time zone.
   */
  demoraDias: number;
  fueraDeTermino: boolean;
  motivoDemora: string | null;
  motivoDemoraDetalle: string | null;
  directorTecnicoNombre: string;
  directorTecnicoApellido: string;
}

export interface ReporteCumplimientoFilter {
  tenantId: string;
  fechaDesde?: string;
  fechaHasta?: string;
}

function cumplimientoWhere(filter: ReporteCumplimientoFilter): Prisma.Sql {
  return Prisma.sql`
    cd.tenant_id = ${filter.tenantId}::uuid
      AND (${filter.fechaDesde ?? null}::date IS NULL OR cd.fecha >= ${filter.fechaDesde ?? null}::date)
      AND (${filter.fechaHasta ?? null}::date IS NULL OR cd.fecha <= ${filter.fechaHasta ?? null}::date)
  `;
}

export async function listCumplimiento(tx: Prisma.TransactionClient, filter: ReporteCumplimientoFilter): Promise<CumplimientoItem[]> {
  return queryCumplimiento(tx, filter, Prisma.empty);
}

export interface CumplimientoPaginado {
  items: CumplimientoItem[];
  total: number;
  /** Total `fueraDeTermino` across all matching rows, not only the current page. */
  fueraDeTermino: number;
}

export async function listCumplimientoPaginado(
  tx: Prisma.TransactionClient,
  filter: ReporteCumplimientoFilter & { page: number; pageSize: number },
): Promise<CumplimientoPaginado> {
  const [conteo] = await tx.$queryRaw<{ total: number; fuera_de_termino: number }[]>`
    SELECT count(*)::int AS total, (count(*) FILTER (WHERE cd.fuera_de_termino))::int AS fuera_de_termino
    FROM fsj.cierre_diario cd
    WHERE ${cumplimientoWhere(filter)}
  `;
  const offset = (filter.page - 1) * filter.pageSize;
  const items = await queryCumplimiento(tx, filter, Prisma.sql`LIMIT ${filter.pageSize} OFFSET ${offset}`);
  return { items, total: conteo?.total ?? 0, fueraDeTermino: conteo?.fuera_de_termino ?? 0 };
}

async function queryCumplimiento(tx: Prisma.TransactionClient, filter: ReporteCumplimientoFilter, limite: Prisma.Sql): Promise<CumplimientoItem[]> {
  const rows = await tx.$queryRaw<
    {
      fecha: string;
      fecha_firma: Date;
      demora_dias: number;
      fuera_de_termino: boolean;
      motivo_demora: string | null;
      motivo_demora_detalle: string | null;
      director_tecnico_nombre: string;
      director_tecnico_apellido: string;
    }[]
  >`
    SELECT
      cd.fecha::text AS fecha,
      cd.fecha_firma AS fecha_firma,
      (fsj.jornada_de(cd.fecha_firma, t.zona_horaria) - cd.fecha)::int AS demora_dias,
      cd.fuera_de_termino AS fuera_de_termino,
      cd.motivo_demora::text AS motivo_demora,
      cd.motivo_demora_detalle AS motivo_demora_detalle,
      u.nombre AS director_tecnico_nombre,
      u.apellido AS director_tecnico_apellido
    FROM fsj.cierre_diario cd
    JOIN fsj.tenant t ON t.id = cd.tenant_id
    JOIN fsj.usuario u ON u.id = cd.director_tecnico_id
    WHERE ${cumplimientoWhere(filter)}
    ORDER BY cd.fecha ASC
    ${limite}
  `;
  return rows.map((r) => ({
    fecha: r.fecha,
    fechaFirma: r.fecha_firma,
    demoraDias: r.demora_dias,
    fueraDeTermino: r.fuera_de_termino,
    motivoDemora: r.motivo_demora,
    motivoDemoraDetalle: r.motivo_demora_detalle,
    directorTecnicoNombre: r.director_tecnico_nombre,
    directorTecnicoApellido: r.director_tecnico_apellido,
  }));
}
