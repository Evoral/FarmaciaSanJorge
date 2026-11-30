/**
 * Contralor rows have no anulación/rectificativo path (INV-L20); the only write here is APERTURA
 * of a controlled droga (`openspec/specs/existencia-inicial/spec.md` R12).
 */
import type { Prisma } from "@/generated/prisma/client";
import type { TipoMovimientoContralor } from "@/generated/prisma/enums";
import type { ListContralorFiltro } from "../domain/filtros";

export interface ContralorListItem {
  id: string;
  numeroCorrelativo: string;
  fechaAsiento: string; // YYYY-MM-DD
  tipoMovimiento: TipoMovimientoContralor;
  drogaDescripcion: string;
  cantidad: string;
  unidadSimbolo: string;
  saldoAnterior: string;
  saldoPosterior: string;
  numeroValeAdquisicion: string | null;
  asientoRecetarioId: string | null;
  asientoRecetarioNumero: string | null;
}

export interface ContralorListResult {
  items: ContralorListItem[];
  total: number;
  page: number;
  pageSize: number;
}

function whereDeFiltro(tenantId: string, libroId: string | undefined, filtro: Pick<ListContralorFiltro, "drogaId" | "fechaDesde" | "fechaHasta">): Prisma.AsientoContralorWhereInput {
  return {
    tenantId,
    libroId,
    drogaId: filtro.drogaId,
    fechaAsiento: filtro.fechaDesde || filtro.fechaHasta ? { gte: filtro.fechaDesde ? new Date(filtro.fechaDesde) : undefined, lte: filtro.fechaHasta ? new Date(filtro.fechaHasta) : undefined } : undefined,
  };
}

const SELECT = {
  id: true,
  numeroCorrelativo: true,
  fechaAsiento: true,
  tipoMovimiento: true,
  drogaDescripcion: true,
  cantidad: true,
  saldoAnterior: true,
  saldoPosterior: true,
  numeroValeAdquisicion: true,
  unidadMedida: { select: { simbolo: true } },
  asientoRecetario: { select: { id: true, numeroCorrelativo: true } },
} satisfies Prisma.AsientoContralorSelect;

type Row = Prisma.AsientoContralorGetPayload<{ select: typeof SELECT }>;

function toItem(row: Row): ContralorListItem {
  return {
    id: row.id,
    numeroCorrelativo: row.numeroCorrelativo.toString(),
    fechaAsiento: row.fechaAsiento.toISOString().slice(0, 10),
    tipoMovimiento: row.tipoMovimiento,
    drogaDescripcion: row.drogaDescripcion,
    cantidad: row.cantidad.toString(),
    unidadSimbolo: row.unidadMedida.simbolo,
    saldoAnterior: row.saldoAnterior.toString(),
    saldoPosterior: row.saldoPosterior.toString(),
    numeroValeAdquisicion: row.numeroValeAdquisicion,
    asientoRecetarioId: row.asientoRecetario?.id ?? null,
    asientoRecetarioNumero: row.asientoRecetario?.numeroCorrelativo.toString() ?? null,
  };
}

export async function getLibroContralorId(tx: Prisma.TransactionClient, tenantId: string, tipoLibro: "PSICOTROPICO" | "ESTUPEFACIENTE"): Promise<string | null> {
  const row = await tx.libroRubricado.findFirst({ where: { tenantId, tipo: tipoLibro, fechaCierre: null }, select: { id: true } });
  return row?.id ?? null;
}

export async function listAsientosContralor(tx: Prisma.TransactionClient, tenantId: string, filtro: ListContralorFiltro): Promise<ContralorListResult> {
  const libroId = filtro.tipoLibro ? (await getLibroContralorId(tx, tenantId, filtro.tipoLibro)) ?? undefined : undefined;
  // A tipoLibro filter with no open libro must return zero rows, never an unfiltered query.
  const where = whereDeFiltro(tenantId, filtro.tipoLibro ? libroId ?? "00000000-0000-0000-0000-000000000000" : undefined, filtro);
  const rows = await tx.asientoContralor.findMany({ where, select: SELECT, orderBy: { numeroCorrelativo: "asc" }, skip: (filtro.page - 1) * filtro.pageSize, take: filtro.pageSize });
  const total = await tx.asientoContralor.count({ where });
  return { items: rows.map(toItem), total, page: filtro.page, pageSize: filtro.pageSize };
}

export interface DrogaContralorOpcion {
  drogaId: string;
  drogaDescripcion: string;
}

/** Distinct drogas in contralor asientos; if a droga has multiple snapshot descriptions, keeps the first alphabetically. */
export async function listDrogasContralor(tx: Prisma.TransactionClient, tenantId: string, filtro: { search?: string; limite: number }): Promise<DrogaContralorOpcion[]> {
  const rows = await tx.asientoContralor.groupBy({
    by: ["drogaId", "drogaDescripcion"],
    where: { tenantId, drogaDescripcion: filtro.search ? { contains: filtro.search, mode: "insensitive" } : undefined },
    orderBy: { drogaDescripcion: "asc" },
    take: filtro.limite * 2,
  });
  const vistas = new Set<string>();
  const opciones: DrogaContralorOpcion[] = [];
  for (const row of rows) {
    if (vistas.has(row.drogaId)) continue;
    vistas.add(row.drogaId);
    opciones.push({ drogaId: row.drogaId, drogaDescripcion: row.drogaDescripcion });
    if (opciones.length === filtro.limite) break;
  }
  return opciones;
}

export async function* iterarAsientosContralorParaExportar(
  tx: Prisma.TransactionClient,
  tenantId: string,
  filtro: Pick<ListContralorFiltro, "tipoLibro" | "drogaId" | "fechaDesde" | "fechaHasta">,
  pageSize: number,
): AsyncGenerator<ContralorListItem[]> {
  const libroId = filtro.tipoLibro ? (await getLibroContralorId(tx, tenantId, filtro.tipoLibro)) ?? undefined : undefined;
  const where = whereDeFiltro(tenantId, filtro.tipoLibro ? libroId ?? "00000000-0000-0000-0000-000000000000" : undefined, filtro);
  let skip = 0;
  for (;;) {
    const rows = await tx.asientoContralor.findMany({ where, select: SELECT, orderBy: { numeroCorrelativo: "asc" }, skip, take: pageSize });
    if (rows.length === 0) return;
    yield rows.map(toItem);
    if (rows.length < pageSize) return;
    skip += pageSize;
  }
}

/** `null` means both contralor libros are kept manually (`openspec/specs/libro-recetario-y-contralor/spec.md` §4). */
export async function getFechaActivacionContralor(tx: Prisma.TransactionClient, tenantId: string): Promise<Date | null> {
  const row = await tx.tenant.findUnique({ where: { id: tenantId }, select: { fechaActivacionContralor: true } });
  return row?.fechaActivacionContralor ?? null;
}

const PLACEHOLDER_UUID = "00000000-0000-0000-0000-000000000000";
const PLACEHOLDER_DATE = new Date(0);

/** `fsj.asiento_contralor_preparar` assigns libro, número, fecha, saldos and hashes, and enforces at most one APERTURA (INV-L15). */
export async function insertAperturaContralor(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; drogaId: string; drogaDescripcion: string; saldo: string; unidadMedidaId: string; registradoPorId: string },
): Promise<{ id: string; numeroCorrelativo: bigint }> {
  return tx.asientoContralor.create({
    data: {
      tenantId: input.tenantId,
      libroId: PLACEHOLDER_UUID,
      numeroCorrelativo: BigInt(0),
      fechaAsiento: PLACEHOLDER_DATE,
      tipoMovimiento: "APERTURA" as TipoMovimientoContralor,
      drogaId: input.drogaId,
      drogaDescripcion: input.drogaDescripcion,
      cantidad: input.saldo,
      unidadMedidaId: input.unidadMedidaId,
      saldoAnterior: "0",
      saldoPosterior: "0",
      hashIntegridad: "",
      hashAnterior: "",
      registradoPorId: input.registradoPorId,
    },
    select: { id: true, numeroCorrelativo: true },
  });
}

export async function tieneAperturaContralor(tx: Prisma.TransactionClient, tenantId: string, drogaId: string, tipoLibro: "PSICOTROPICO" | "ESTUPEFACIENTE"): Promise<boolean> {
  const row = await tx.asientoContralor.findFirst({
    where: { tenantId, drogaId, tipoMovimiento: "APERTURA", libro: { tipo: tipoLibro, fechaCierre: null } },
    select: { id: true },
  });
  return row !== null;
}
