/** Global catalog (`fsj.unidad_medida` has no `tenant_id` or RLS); DB enforces `INV-M01..M04` via `fsj.convertir` and triggers. */
import type { Prisma } from "@/generated/prisma/client";
import type { TipoMagnitud as PrismaTipoMagnitud } from "@/generated/prisma/enums";

export interface ListUnidadesFilter {
  search?: string;
  tipoMagnitud?: PrismaTipoMagnitud;
  /** `true` = `fecha_baja IS NULL`; `false` = only baja; omitted = both. */
  soloVigentes?: boolean;
  page: number;
  pageSize: number;
}

export interface UnidadListItem {
  id: string;
  codigo: string;
  nombre: string;
  simbolo: string;
  tipoMagnitud: PrismaTipoMagnitud;
  factorABase: string;
  esBase: boolean;
  usada: boolean;
  fechaBaja: Date | null;
  motivoBaja: string | null;
}

export interface ListUnidadesResult {
  items: UnidadListItem[];
  total: number;
  page: number;
  pageSize: number;
}

function buildWhere(filter: ListUnidadesFilter): Prisma.UnidadMedidaWhereInput {
  const where: Prisma.UnidadMedidaWhereInput = {};

  if (filter.search && filter.search.trim().length > 0) {
    const term = filter.search.trim();
    where.OR = [
      { codigo: { contains: term, mode: "insensitive" } },
      { nombre: { contains: term, mode: "insensitive" } },
      { simbolo: { contains: term, mode: "insensitive" } },
    ];
  }

  if (filter.tipoMagnitud) where.tipoMagnitud = filter.tipoMagnitud;

  if (filter.soloVigentes === true) where.fechaBaja = null;
  else if (filter.soloVigentes === false) where.fechaBaja = { not: null };

  return where;
}

export async function listUnidades(tx: Prisma.TransactionClient, filter: ListUnidadesFilter): Promise<ListUnidadesResult> {
  const where = buildWhere(filter);
  const skip = (filter.page - 1) * filter.pageSize;

  const total = await tx.unidadMedida.count({ where });
  const rows = await tx.unidadMedida.findMany({
    where,
    orderBy: [{ tipoMagnitud: "asc" }, { nombre: "asc" }],
    skip,
    take: filter.pageSize,
    select: { id: true, codigo: true, nombre: true, simbolo: true, tipoMagnitud: true, factorABase: true, esBase: true, usada: true, fechaBaja: true, motivoBaja: true },
  });

  return {
    items: rows.map((row) => ({ ...row, factorABase: row.factorABase.toString() })),
    total,
    page: filter.page,
    pageSize: filter.pageSize,
  };
}

export interface UnidadCatalogoItem {
  id: string;
  codigo: string;
  simbolo: string;
  tipoMagnitud: PrismaTipoMagnitud;
  factorABase: string;
  esBase: boolean;
  /** `false` once dada de baja: still formats old quantities, but is never offered in a picker. */
  vigente: boolean;
}

/** Includes baja units so historical quantities still render with their unit. */
export async function listCatalogoUnidades(tx: Prisma.TransactionClient): Promise<UnidadCatalogoItem[]> {
  const rows = await tx.unidadMedida.findMany({
    orderBy: [{ tipoMagnitud: "asc" }, { factorABase: "asc" }],
    select: { id: true, codigo: true, simbolo: true, tipoMagnitud: true, factorABase: true, esBase: true, fechaBaja: true },
  });
  return rows.map(({ fechaBaja, ...row }) => ({ ...row, factorABase: row.factorABase.toString(), vigente: fechaBaja === null }));
}

export interface UnidadParaAccion {
  id: string;
  codigo: string;
  nombre: string;
  simbolo: string;
  tipoMagnitud: PrismaTipoMagnitud;
  factorABase: string;
  esBase: boolean;
  usada: boolean;
  fechaBaja: Date | null;
  motivoBaja: string | null;
}

export async function getUnidadParaAccion(tx: Prisma.TransactionClient, id: string): Promise<UnidadParaAccion | null> {
  const row = await tx.unidadMedida.findUnique({
    where: { id },
    select: { id: true, codigo: true, nombre: true, simbolo: true, tipoMagnitud: true, factorABase: true, esBase: true, usada: true, fechaBaja: true, motivoBaja: true },
  });
  if (!row) return null;
  return { ...row, factorABase: row.factorABase.toString() };
}

export async function existeCodigo(tx: Prisma.TransactionClient, codigo: string, excludeId?: string): Promise<boolean> {
  const row = await tx.unidadMedida.findFirst({
    where: { codigo, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { id: true },
  });
  return row !== null;
}

/** Acquires `FOR UPDATE` before callers read current state to prevent concurrent edit/baja races. */
export async function lockUnidadParaAccion(tx: Prisma.TransactionClient, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.unidad_medida WHERE id = ${id}::uuid FOR UPDATE
  `;
  return rows.length === 1;
}

/** Cross-tenant drug count via `SECURITY DEFINER` `fsj.contar_drogas_por_unidad` (RLS on `drogas` would undercount). */
export async function contarDrogasQueUsanUnidad(tx: Prisma.TransactionClient, unidadId: string): Promise<number> {
  const rows = await tx.$queryRaw<{ count: number }[]>`
    SELECT fsj.contar_drogas_por_unidad(${unidadId}::uuid) AS count
  `;
  return rows[0]?.count ?? 0;
}

export interface NuevaUnidadInput {
  codigo: string;
  nombre: string;
  simbolo: string;
  tipoMagnitud: PrismaTipoMagnitud;
  factorABase: string;
  esBase: boolean;
}

export async function insertUnidad(tx: Prisma.TransactionClient, input: NuevaUnidadInput): Promise<{ id: string }> {
  return tx.unidadMedida.create({
    data: {
      codigo: input.codigo,
      nombre: input.nombre,
      simbolo: input.simbolo,
      tipoMagnitud: input.tipoMagnitud,
      factorABase: input.factorABase,
      esBase: input.esBase,
    },
    select: { id: true },
  });
}

export interface EditarUnidadInput {
  id: string;
  codigo: string;
  nombre: string;
  simbolo: string;
  /** Omitted when `usada` (`INV-M04` forbids changing classification once used). */
  tipoMagnitud?: PrismaTipoMagnitud;
  factorABase?: string;
}

export interface EditarUnidadVersion {
  codigo: string;
  nombre: string;
  simbolo: string;
  tipoMagnitud: PrismaTipoMagnitud;
  factorABase: string;
}

/** Optimistic-concurrency UPDATE matching `version`; returns `false` if 0 rows matched. */
export async function updateUnidadDatos(tx: Prisma.TransactionClient, input: EditarUnidadInput, version: EditarUnidadVersion): Promise<boolean> {
  const result = await tx.unidadMedida.updateMany({
    where: {
      id: input.id,
      codigo: version.codigo,
      nombre: version.nombre,
      simbolo: version.simbolo,
      tipoMagnitud: version.tipoMagnitud,
      factorABase: version.factorABase,
    },
    data: {
      codigo: input.codigo,
      nombre: input.nombre,
      simbolo: input.simbolo,
      ...(input.tipoMagnitud !== undefined ? { tipoMagnitud: input.tipoMagnitud } : {}),
      ...(input.factorABase !== undefined ? { factorABase: input.factorABase } : {}),
    },
  });
  return result.count === 1;
}

export interface CambiarBajaUnidadInput {
  id: string;
  fechaBaja: Date | null;
  motivoBaja: string | null;
}

export async function cambiarBajaUnidad(tx: Prisma.TransactionClient, input: CambiarBajaUnidadInput): Promise<void> {
  await tx.unidadMedida.update({
    where: { id: input.id },
    data: { fechaBaja: input.fechaBaja, motivoBaja: input.motivoBaja },
  });
}
