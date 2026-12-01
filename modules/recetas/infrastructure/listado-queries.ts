import type { Prisma } from "@/generated/prisma/client";
import type { EstadoReceta, OrigenReceta } from "../domain/receta";
import type { FiltroPagoReceta } from "../domain/pago";
import { rangoDeJornadas } from "@/shared/time/jornada";
import { buscarPersonasPorNombre } from "@/shared/db/busqueda-persona";

export interface ListRecetasFilter {
  tenantId: string;
  estado?: EstadoReceta;
  pacienteId?: string;
  medicoId?: string;
  paciente?: string;
  medico?: string;
  numeroInterno?: string;
  desde?: string;
  hasta?: string;
  ingresoDesde?: string;
  ingresoHasta?: string;
  pago?: FiltroPagoReceta;
  page: number;
  pageSize: number;
}

export interface RecetaListItem {
  id: string;
  numeroInterno: string;
  pacienteNombre: string;
  pacienteApellido: string;
  medicoNombre: string;
  medicoApellido: string;
  fechaPrescripcion: Date;
  origen: OrigenReceta;
  estado: EstadoReceta;
}

export interface RecetaListadoItem extends RecetaListItem {
  fechaIngreso: Date;
  pagada: boolean;
  /** Mirrors `editarReceta` editability (minus permiso): PENDIENTE_PREPARACION and no active preparación. */
  editable: boolean;
}

export interface ListRecetasResult {
  items: RecetaListadoItem[];
  total: number;
  page: number;
  pageSize: number;
  /** Tenant time zone for formatting `fechaIngreso` in local time. */
  zonaHoraria: string;
}

async function recetasConFichaConPreparacion(tx: Prisma.TransactionClient, tenantId: string, recetaIds: string[]): Promise<Set<string>> {
  if (recetaIds.length === 0) return new Set();
  const rows = await tx.$queryRaw<{ receta_id: string }[]>`
    SELECT DISTINCT ir.receta_id
    FROM fsj.ficha_tecnica ft
    JOIN fsj.item_receta ir ON ir.tenant_id = ft.tenant_id AND ir.id = ft.item_receta_id
    JOIN fsj.preparacion p ON p.tenant_id = ft.tenant_id AND p.ficha_tecnica_id = ft.id
    WHERE ft.tenant_id = ${tenantId}::uuid AND ir.receta_id = ANY(${recetaIds}::uuid[]) AND p.estado <> 'DESCARTADA'
  `;
  return new Set(rows.map((r) => r.receta_id));
}

async function buildWhere(tx: Prisma.TransactionClient, filter: ListRecetasFilter, zonaHoraria: string): Promise<Prisma.RecetaWhereInput> {
  const where: Prisma.RecetaWhereInput = { tenantId: filter.tenantId };
  const and: Prisma.RecetaWhereInput[] = [];
  if (filter.estado) where.estado = filter.estado;
  if (filter.pacienteId) where.pacienteId = filter.pacienteId;
  if (filter.medicoId) where.medicoId = filter.medicoId;
  const paciente = filter.paciente?.trim();
  if (paciente) {
    const porNombre = await buscarPersonasPorNombre(tx, "paciente", filter.tenantId, paciente);
    and.push({ OR: [{ pacienteId: { in: porNombre } }, { paciente: { dni: { contains: paciente } } }, { paciente: { cuil: { contains: paciente } } }] });
  }
  const medico = filter.medico?.trim();
  if (medico) {
    const porNombre = await buscarPersonasPorNombre(tx, "medico", filter.tenantId, medico);
    and.push({ OR: [{ medicoId: { in: porNombre } }, { medico: { matricula: { contains: medico, mode: "insensitive" } } }] });
  }
  if (and.length > 0) where.AND = and;
  if (filter.pago) where.pagada = filter.pago === "pagadas";
  if (filter.numeroInterno && filter.numeroInterno.trim().length > 0) {
    const parsed = BigInt(filter.numeroInterno.trim().replace(/[^0-9]/g, "") || "-1");
    where.numeroInterno = parsed >= BigInt(0) ? parsed : BigInt(-1);
  }
  if (filter.desde || filter.hasta) {
    where.fechaPrescripcion = {
      ...(filter.desde ? { gte: new Date(`${filter.desde}T00:00:00Z`) } : {}),
      ...(filter.hasta ? { lte: new Date(`${filter.hasta}T00:00:00Z`) } : {}),
    };
  }
  if (filter.ingresoDesde || filter.ingresoHasta) {
    // Calendar days in the pharmacy's time zone, not UTC (fecha_ingreso is a timestamptz).
    const { desde, hastaExclusivo } = rangoDeJornadas(filter.ingresoDesde, filter.ingresoHasta, zonaHoraria);
    where.fechaIngreso = {
      ...(desde ? { gte: desde } : {}),
      ...(hastaExclusivo ? { lt: hastaExclusivo } : {}),
    };
  }
  return where;
}

export async function listRecetas(tx: Prisma.TransactionClient, filter: ListRecetasFilter): Promise<ListRecetasResult> {
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: filter.tenantId }, select: { zonaHoraria: true } });
  const where = await buildWhere(tx, filter, tenant.zonaHoraria);
  const skip = (filter.page - 1) * filter.pageSize;

  const rows = await tx.receta.findMany({
    where,
    orderBy: [{ fechaIngreso: "desc" }],
    skip,
    take: filter.pageSize,
    select: {
      id: true,
      numeroInterno: true,
      fechaPrescripcion: true,
      fechaIngreso: true,
      origen: true,
      estado: true,
      pagada: true,
      paciente: { select: { nombre: true, apellido: true } },
      medico: { select: { nombre: true, apellido: true } },
    },
  });
  // Skip COUNT round trip when a short page already determines the total.
  const paginaCorta = rows.length < filter.pageSize && (skip === 0 || rows.length > 0);
  const total = paginaCorta ? skip + rows.length : await tx.receta.count({ where });

  const pendientes = rows.filter((r) => r.estado === "PENDIENTE_PREPARACION").map((r) => r.id);
  const conPreparacion = await recetasConFichaConPreparacion(tx, filter.tenantId, pendientes);

  return {
    items: rows.map((r) => ({
      id: r.id,
      numeroInterno: r.numeroInterno.toString(),
      pacienteNombre: r.paciente.nombre,
      pacienteApellido: r.paciente.apellido,
      medicoNombre: r.medico.nombre,
      medicoApellido: r.medico.apellido,
      fechaPrescripcion: r.fechaPrescripcion,
      fechaIngreso: r.fechaIngreso,
      origen: r.origen,
      estado: r.estado,
      pagada: r.pagada,
      editable: r.estado === "PENDIENTE_PREPARACION" && !conPreparacion.has(r.id),
    })),
    total,
    page: filter.page,
    pageSize: filter.pageSize,
    zonaHoraria: tenant.zonaHoraria,
  };
}

export interface CountRecetasPorEstadoItem {
  estado: EstadoReceta;
  cantidad: number;
}

export async function zonaHorariaTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { zonaHoraria: true } });
  return tenant.zonaHoraria;
}

export async function countRecetasPorEstado(tx: Prisma.TransactionClient, tenantId: string, ingresoDesde?: Date): Promise<CountRecetasPorEstadoItem[]> {
  const where: Prisma.RecetaWhereInput = { tenantId, ...(ingresoDesde ? { fechaIngreso: { gte: ingresoDesde } } : {}) };
  const rows = await tx.receta.groupBy({ by: ["estado"], where, _count: { _all: true } });
  return rows.map((row) => ({ estado: row.estado, cantidad: row._count._all }));
}
