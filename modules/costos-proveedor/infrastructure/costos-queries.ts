import { Prisma } from "@/generated/prisma/client";
import { drogaCoincideSql } from "@/shared/db/busqueda-droga";
import { fechaADate, isoDate } from "./fechas-sql";

export interface ListCostosVigentesFilter {
  proveedorId?: string;
  drogaId?: string;
  fechaDesde?: string;
  fechaHasta?: string;
  origen?: "manual" | "lista";
  limiteDesactualizado: string;
  soloDesactualizados?: boolean;
  page: number;
  pageSize: number;
}

export interface CostoProveedorListItem {
  id: string;
  drogaId: string;
  drogaNombre: string;
  drogaUnidadBaseSimbolo: string;
  proveedorId: string;
  proveedorRazonSocial: string;
  proveedorDeBaja: boolean;
  precioInformado: string;
  unidadPrecioId: string;
  unidadPrecioSimbolo: string;
  costoUnitario: string;
  alicuotaIva: string;
  precioInformadoConIva: string;
  costoUnitarioConIva: string;
  fechaPrecio: string;
  descripcionProveedor: string | null;
  listaPrecioId: string | null;
  listaNombreArchivo: string | null;
  motivo: string | null;
  vigenteDesde: Date;
}

export interface ListCostosVigentesResult {
  items: CostoProveedorListItem[];
  total: number;
  totalDesactualizados: number;
  page: number;
  pageSize: number;
}

export async function listCostosVigentes(tx: Prisma.TransactionClient, tenantId: string, filter: ListCostosVigentesFilter): Promise<ListCostosVigentesResult> {
  const filtros: Prisma.CostoProveedorWhereInput[] = [];
  if (filter.proveedorId) filtros.push({ proveedorId: filter.proveedorId });
  if (filter.drogaId) filtros.push({ drogaId: filter.drogaId });
  if (filter.fechaDesde) filtros.push({ fechaPrecio: { gte: fechaADate(filter.fechaDesde) } });
  if (filter.fechaHasta) filtros.push({ fechaPrecio: { lte: fechaADate(filter.fechaHasta) } });
  if (filter.origen === "manual") filtros.push({ listaPrecioId: null });
  if (filter.origen === "lista") filtros.push({ listaPrecioId: { not: null } });
  const base: Prisma.CostoProveedorWhereInput = { tenantId, vigenteHasta: null, AND: filtros };
  const desactualizados: Prisma.CostoProveedorWhereInput = { ...base, AND: [...filtros, { fechaPrecio: { lte: fechaADate(filter.limiteDesactualizado) } }] };
  const where = filter.soloDesactualizados ? desactualizados : base;

  const total = await tx.costoProveedor.count({ where });
  const totalDesactualizados = filter.soloDesactualizados ? total : await tx.costoProveedor.count({ where: desactualizados });
  const rows = await tx.costoProveedor.findMany({
    where,
    orderBy: [{ droga: { nombre: "asc" } }, { proveedor: { razonSocial: "asc" } }, { id: "asc" }],
    skip: (filter.page - 1) * filter.pageSize,
    take: filter.pageSize,
    select: {
      id: true,
      drogaId: true,
      proveedorId: true,
      precioInformado: true,
      unidadPrecioId: true,
      costoUnitario: true,
      alicuotaIva: true,
      precioInformadoConIva: true,
      costoUnitarioConIva: true,
      fechaPrecio: true,
      descripcionProveedor: true,
      listaPrecioId: true,
      motivo: true,
      vigenteDesde: true,
      droga: { select: { nombre: true, unidadBase: { select: { simbolo: true } } } },
      proveedor: { select: { razonSocial: true, fechaBaja: true } },
      unidadPrecio: { select: { simbolo: true } },
      listaPrecio: { select: { nombreArchivo: true } },
    },
  });

  return {
    items: rows.map((row) => ({
      id: row.id,
      drogaId: row.drogaId,
      drogaNombre: row.droga.nombre,
      drogaUnidadBaseSimbolo: row.droga.unidadBase.simbolo,
      proveedorId: row.proveedorId,
      proveedorRazonSocial: row.proveedor.razonSocial,
      proveedorDeBaja: row.proveedor.fechaBaja !== null,
      precioInformado: row.precioInformado.toFixed(),
      unidadPrecioId: row.unidadPrecioId,
      unidadPrecioSimbolo: row.unidadPrecio.simbolo,
      costoUnitario: row.costoUnitario.toFixed(),
      alicuotaIva: row.alicuotaIva.toFixed(),
      precioInformadoConIva: row.precioInformadoConIva.toFixed(),
      costoUnitarioConIva: row.costoUnitarioConIva.toFixed(),
      fechaPrecio: isoDate(row.fechaPrecio),
      descripcionProveedor: row.descripcionProveedor,
      listaPrecioId: row.listaPrecioId,
      listaNombreArchivo: row.listaPrecio?.nombreArchivo ?? null,
      motivo: row.motivo,
      vigenteDesde: row.vigenteDesde,
    })),
    total,
    totalDesactualizados,
    page: filter.page,
    pageSize: filter.pageSize,
  };
}

export interface HistorialCostoItem {
  id: string;
  precioInformado: string;
  unidadPrecioSimbolo: string;
  costoUnitario: string;
  alicuotaIva: string;
  precioInformadoConIva: string;
  costoUnitarioConIva: string;
  fechaPrecio: string;
  descripcionProveedor: string | null;
  listaPrecioId: string | null;
  listaNombreArchivo: string | null;
  motivo: string | null;
  vigenteDesde: Date;
  vigenteHasta: Date | null;
  creadoPorNombre: string;
  creadoPorApellido: string;
  /** From `BAJA` audit record: `costo_proveedor.motivo` is immutable (R2, R11). */
  bajaMotivo: string | null;
}

export async function listHistorialCosto(tx: Prisma.TransactionClient, tenantId: string, drogaId: string, proveedorId: string): Promise<HistorialCostoItem[]> {
  const rows = await tx.costoProveedor.findMany({
    where: { tenantId, drogaId, proveedorId },
    orderBy: [{ vigenteDesde: "desc" }, { vigenteHasta: { sort: "desc", nulls: "first" } }, { id: "asc" }],
    select: {
      id: true,
      precioInformado: true,
      costoUnitario: true,
      alicuotaIva: true,
      precioInformadoConIva: true,
      costoUnitarioConIva: true,
      fechaPrecio: true,
      descripcionProveedor: true,
      listaPrecioId: true,
      motivo: true,
      vigenteDesde: true,
      vigenteHasta: true,
      unidadPrecio: { select: { simbolo: true } },
      listaPrecio: { select: { nombreArchivo: true } },
      creadoPor: { select: { nombre: true, apellido: true } },
    },
  });
  const cerradas = rows.filter((row) => row.vigenteHasta !== null).map((row) => row.id);
  const bajas =
    cerradas.length === 0
      ? []
      : await tx.registroAuditoria.findMany({
          where: { tenantId, entidad: "costo_proveedor", accion: "BAJA", entidadId: { in: cerradas } },
          orderBy: { ocurridoEn: "desc" },
          select: { entidadId: true, motivo: true },
        });
  const motivoBaja = new Map<string, string | null>();
  for (const baja of bajas) if (!motivoBaja.has(baja.entidadId)) motivoBaja.set(baja.entidadId, baja.motivo);

  return rows.map((row) => ({
    id: row.id,
    precioInformado: row.precioInformado.toFixed(),
    unidadPrecioSimbolo: row.unidadPrecio.simbolo,
    costoUnitario: row.costoUnitario.toFixed(),
    alicuotaIva: row.alicuotaIva.toFixed(),
    precioInformadoConIva: row.precioInformadoConIva.toFixed(),
    costoUnitarioConIva: row.costoUnitarioConIva.toFixed(),
    fechaPrecio: isoDate(row.fechaPrecio),
    descripcionProveedor: row.descripcionProveedor,
    listaPrecioId: row.listaPrecioId,
    listaNombreArchivo: row.listaPrecio?.nombreArchivo ?? null,
    motivo: row.motivo,
    vigenteDesde: row.vigenteDesde,
    vigenteHasta: row.vigenteHasta,
    creadoPorNombre: row.creadoPor.nombre,
    creadoPorApellido: row.creadoPor.apellido,
    bajaMotivo: motivoBaja.get(row.id) ?? null,
  }));
}

export interface CostoProveedorCandidato {
  id: string;
  drogaId: string;
  proveedorId: string;
  proveedorNombre: string;
  proveedorDeBaja: boolean;
  precioInformado: string;
  unidadPrecioSimbolo: string;
  costoUnitario: string;
  alicuotaIva: string;
  precioInformadoConIva: string;
  costoUnitarioConIva: string;
  fechaPrecio: string;
  vigenteDesde: Date;
}

/** Ordered by `(drogaId, proveedorId)` so tie-breaking in `elegirCostoProveedor` is deterministic; includes baja proveedores so callers can distinguish "no costo" from "only baja". */
export async function getCostosProveedorVigentesDeDrogas(tx: Prisma.TransactionClient, tenantId: string, drogaIds: readonly string[]): Promise<CostoProveedorCandidato[]> {
  if (drogaIds.length === 0) return [];
  const rows = await tx.costoProveedor.findMany({
    where: { tenantId, vigenteHasta: null, drogaId: { in: [...new Set(drogaIds)] } },
    orderBy: [{ drogaId: "asc" }, { proveedorId: "asc" }],
    select: {
      id: true,
      drogaId: true,
      proveedorId: true,
      precioInformado: true,
      costoUnitario: true,
      alicuotaIva: true,
      precioInformadoConIva: true,
      costoUnitarioConIva: true,
      fechaPrecio: true,
      vigenteDesde: true,
      proveedor: { select: { razonSocial: true, fechaBaja: true } },
      unidadPrecio: { select: { simbolo: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    drogaId: row.drogaId,
    proveedorId: row.proveedorId,
    proveedorNombre: row.proveedor.razonSocial,
    proveedorDeBaja: row.proveedor.fechaBaja !== null,
    precioInformado: row.precioInformado.toFixed(),
    unidadPrecioSimbolo: row.unidadPrecio.simbolo,
    costoUnitario: row.costoUnitario.toFixed(),
    alicuotaIva: row.alicuotaIva.toFixed(),
    precioInformadoConIva: row.precioInformadoConIva.toFixed(),
    costoUnitarioConIva: row.costoUnitarioConIva.toFixed(),
    fechaPrecio: isoDate(row.fechaPrecio),
    vigenteDesde: row.vigenteDesde,
  }));
}

export interface ListSinCostoFilter {
  search?: string;
  tipo: "droga" | "excipiente" | "material" | "todos";
  page: number;
  pageSize: number;
}

export interface ItemSinCosto {
  id: string;
  nombre: string;
  clase: string;
  unidadBaseSimbolo: string;
}

export interface ListSinCostoResult {
  items: ItemSinCosto[];
  total: number;
  page: number;
  pageSize: number;
}

const CLASE_POR_TIPO = { droga: "DROGA", excipiente: "EXCIPIENTE", material: "MATERIAL" } as const;

export async function listSinCosto(
  tx: Prisma.TransactionClient,
  tenantId: string,
  filter: ListSinCostoFilter,
): Promise<ListSinCostoResult> {
  const search = filter.search?.trim() || null;
  const skip = (filter.page - 1) * filter.pageSize;
  const pageSize = filter.pageSize;

  const claseSql = filter.tipo === "todos" ? Prisma.empty : Prisma.sql`AND d.clase = ${CLASE_POR_TIPO[filter.tipo]}::fsj.clase_droga`;

  const rows = await tx.$queryRaw<{
    id: string;
    nombre: string;
    clase: string;
    unidad_base_simbolo: string;
  }[]>`
    SELECT
      d.id::text AS id,
      d.nombre::text AS nombre,
      d.clase::text AS clase,
      u.simbolo::text AS unidad_base_simbolo
    FROM fsj.droga d
    JOIN fsj.unidad_medida u ON u.id = d.unidad_base_id
    WHERE d.tenant_id = ${tenantId}::uuid
      AND d.fecha_baja IS NULL
      ${claseSql}
      AND ${drogaCoincideSql("d", search)}
      AND NOT EXISTS (
        SELECT 1
        FROM fsj.costo_proveedor cp
        WHERE cp.tenant_id = d.tenant_id
          AND cp.droga_id = d.id
          AND cp.vigente_hasta IS NULL
      )
    ORDER BY d.nombre ASC, d.id ASC
    LIMIT ${pageSize} OFFSET ${skip}
  `;

  const totalRows = await tx.$queryRaw<{ total: bigint }[]>`
    SELECT count(*)::bigint AS total
    FROM fsj.droga d
    WHERE d.tenant_id = ${tenantId}::uuid
      AND d.fecha_baja IS NULL
      ${claseSql}
      AND ${drogaCoincideSql("d", search)}
      AND NOT EXISTS (
        SELECT 1
        FROM fsj.costo_proveedor cp
        WHERE cp.tenant_id = d.tenant_id
          AND cp.droga_id = d.id
          AND cp.vigente_hasta IS NULL
      )
  `;

  return {
    items: rows.map((r) => ({
      id: r.id,
      nombre: r.nombre,
      clase: r.clase,
      unidadBaseSimbolo: r.unidad_base_simbolo,
    })),
    total: Number(totalRows[0]?.total ?? BigInt(0)),
    page: filter.page,
    pageSize: filter.pageSize,
  };
}
