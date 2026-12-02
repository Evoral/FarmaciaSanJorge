import type { Prisma } from "@/generated/prisma/client";
import { resolverEstadoVisualAsiento } from "@/modules/libro/domain/estado-visual";
import type { EstadoVisualAsiento } from "@/modules/libro/domain/estado-visual";

export interface JornadaPendienteRow {
  fecha: string;
  cantidadRecetario: number;
  cantidadContralor: number;
}

export async function listJornadasPendientes(tx: Prisma.TransactionClient, tenantId: string): Promise<JornadaPendienteRow[]> {
  const rows = await tx.$queryRaw<{ fecha: string; cantidad_recetario: number; cantidad_contralor: number }[]>`
    SELECT fecha::text AS fecha, sum(cantidad_recetario)::int AS cantidad_recetario, sum(cantidad_contralor)::int AS cantidad_contralor
    FROM (
      SELECT fecha_asiento AS fecha, count(*)::int AS cantidad_recetario, 0::int AS cantidad_contralor
      FROM fsj.asiento_recetario
      WHERE tenant_id = ${tenantId}::uuid AND estado = 'VIGENTE' AND cierre_diario_id IS NULL
      GROUP BY fecha_asiento
      UNION ALL
      SELECT fecha_asiento AS fecha, 0::int AS cantidad_recetario, count(*)::int AS cantidad_contralor
      FROM fsj.asiento_contralor
      WHERE tenant_id = ${tenantId}::uuid AND estado = 'VIGENTE' AND cierre_diario_id IS NULL
      GROUP BY fecha_asiento
    ) x
    WHERE fecha < fsj.jornada_actual(${tenantId}::uuid)
    GROUP BY fecha
    ORDER BY fecha ASC
  `;
  return rows.map((r) => ({ fecha: r.fecha, cantidadRecetario: r.cantidad_recetario, cantidadContralor: r.cantidad_contralor }));
}

/** Uses `UNION` (not `UNION ALL`) to deduplicate fechas that have both unsigned recetario and contralor asientos. */
export async function getResumenPendientes(tx: Prisma.TransactionClient, tenantId: string): Promise<{ cantidad: number; masAntiguaFecha: string | null }> {
  const rows = await tx.$queryRaw<{ cantidad: number; mas_antigua: string | null }[]>`
    SELECT count(*)::int AS cantidad, min(fecha)::text AS mas_antigua
    FROM (
      SELECT fecha_asiento AS fecha
      FROM fsj.asiento_recetario
      WHERE tenant_id = ${tenantId}::uuid AND estado = 'VIGENTE' AND cierre_diario_id IS NULL
      UNION
      SELECT fecha_asiento AS fecha
      FROM fsj.asiento_contralor
      WHERE tenant_id = ${tenantId}::uuid AND estado = 'VIGENTE' AND cierre_diario_id IS NULL
    ) x
    WHERE fecha < fsj.jornada_actual(${tenantId}::uuid)
  `;
  const row = rows[0];
  return { cantidad: row?.cantidad ?? 0, masAntiguaFecha: row?.mas_antigua ?? null };
}

/** Lists all estados (including ANULADO) so the DT reviews everything that happened that day, even though firma only attaches VIGENTE ones. */
export interface AsientoJornadaItem {
  id: string;
  numeroCorrelativo: string;
  esRectificativo: boolean;
  asientoOriginalNumeroCorrelativo: string | null;
  pacienteTexto: string;
  medicoTexto: string;
  formulaTexto: string;
  estadoVisual: EstadoVisualAsiento;
}

export interface ListAsientosJornadaFilter {
  tenantId: string;
  fecha: string;
  page: number;
  pageSize: number;
}

export async function listAsientosJornada(tx: Prisma.TransactionClient, filter: ListAsientosJornadaFilter): Promise<{ items: AsientoJornadaItem[]; total: number }> {
  const where: Prisma.AsientoRecetarioWhereInput = { tenantId: filter.tenantId, fechaAsiento: new Date(filter.fecha) };

  const total = await tx.asientoRecetario.count({ where });
  const rows = await tx.asientoRecetario.findMany({
    where,
    orderBy: { numeroCorrelativo: "asc" },
    skip: (filter.page - 1) * filter.pageSize,
    take: filter.pageSize,
    select: {
      id: true,
      numeroCorrelativo: true,
      origen: true,
      pacienteTexto: true,
      medicoTexto: true,
      formulaTexto: true,
      estado: true,
      anulacion: {
        select: {
          motivo: true,
          anuladoEn: true,
          anuladoPor: { select: { nombre: true, apellido: true } },
          autorizadoPor: { select: { nombre: true, apellido: true } },
        },
      },
      rectificativos: { select: { numeroCorrelativo: true }, take: 1 },
      asientoOriginal: { select: { numeroCorrelativo: true } },
    },
  });

  return {
    total,
    items: rows.map((a) => ({
      id: a.id,
      numeroCorrelativo: a.numeroCorrelativo.toString(),
      esRectificativo: a.origen === "RECTIFICATIVO",
      asientoOriginalNumeroCorrelativo: a.asientoOriginal ? a.asientoOriginal.numeroCorrelativo.toString() : null,
      pacienteTexto: a.pacienteTexto,
      medicoTexto: a.medicoTexto,
      formulaTexto: a.formulaTexto,
      estadoVisual: resolverEstadoVisualAsiento({
        estado: a.estado,
        anulacion: a.anulacion
          ? {
              motivo: a.anulacion.motivo,
              anuladoEn: a.anulacion.anuladoEn,
              anuladoPorNombre: `${a.anulacion.anuladoPor.nombre} ${a.anulacion.anuladoPor.apellido}`,
              autorizadoPorNombre: `${a.anulacion.autorizadoPor.nombre} ${a.anulacion.autorizadoPor.apellido}`,
            }
          : null,
        rectificativoNumeroCorrelativo: a.rectificativos[0] ? a.rectificativos[0].numeroCorrelativo.toString() : null,
      }),
    })),
  };
}
