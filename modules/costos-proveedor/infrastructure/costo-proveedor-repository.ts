/**
 * Prisma-backed repository for `fsj.costo_proveedor` and `fsj.lista_precio_proveedor` (openspec/specs/costos-proveedor/spec.md).
 * Partial unique index `costo_proveedor_una_vigente_por_par` guards concurrent inserts when a pair has no existing vigente row to lock.
 */
import { Prisma } from "@/generated/prisma/client";
import { drogaCoincideSql } from "@/shared/db/busqueda-droga";
import type { AliasDroga } from "@/modules/recetas/domain/importacion-receta";
import { ALICUOTA_IVA_POR_DEFECTO, parsearAlicuotaIva } from "../domain/costo-proveedor";
import type { DrogaParaLista, UnidadParaLista, VigenteParaLista } from "../domain/importacion-lista";

export { ahoraServidor } from "@/shared/db/ahora-servidor";

function isoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** UTC midnight `Date` for Prisma `date` columns. */
function fechaADate(value: string): Date {
  return new Date(`${value}T00:00:00Z`);
}

/** `fsj.jornada_actual(tenant)` as `YYYY-MM-DD`: pharmacy's business day, never client clock (R8). */
export async function jornadaActualTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const rows = await tx.$queryRaw<{ jornada: string }[]>`
    SELECT fsj.jornada_actual(${tenantId}::uuid)::text AS jornada
  `;
  if (!rows[0]) throw new Error(`jornadaActualTenant: no row for tenant ${tenantId}`);
  return rows[0].jornada;
}

export interface ContextoTemporal {
  jornadaActual: string;
  zonaHoraria: string;
}

export async function getContextoTemporal(tx: Prisma.TransactionClient, tenantId: string): Promise<ContextoTemporal> {
  const jornadaActual = await jornadaActualTenant(tx, tenantId);
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { zonaHoraria: true } });
  return { jornadaActual, zonaHoraria: tenant.zonaHoraria };
}

/** Global unit catalog (no tenant filter); includes bajas so callers can distinguish missing vs dada de baja. */
export interface UnidadCosto {
  id: string;
  codigo: string;
  simbolo: string;
  tipoMagnitud: string;
  factorABase: string;
  fechaBaja: Date | null;
}

export async function getUnidadesParaCosto(tx: Prisma.TransactionClient, unidadIds: readonly string[]): Promise<Map<string, UnidadCosto>> {
  if (unidadIds.length === 0) return new Map();
  const rows = await tx.unidadMedida.findMany({
    where: { id: { in: [...new Set(unidadIds)] } },
    select: { id: true, codigo: true, simbolo: true, tipoMagnitud: true, factorABase: true, fechaBaja: true },
  });
  return new Map(rows.map((row) => [row.id, { ...row, factorABase: row.factorABase.toFixed() }]));
}

export interface DrogaParaCosto {
  id: string;
  nombre: string;
  fechaBaja: Date | null;
  unidadBaseId: string;
}

export async function getDrogasParaCosto(tx: Prisma.TransactionClient, tenantId: string, drogaIds: readonly string[]): Promise<Map<string, DrogaParaCosto>> {
  if (drogaIds.length === 0) return new Map();
  const rows = await tx.droga.findMany({
    where: { tenantId, id: { in: [...new Set(drogaIds)] } },
    select: { id: true, nombre: true, fechaBaja: true, unidadBaseId: true },
  });
  return new Map(rows.map((row) => [row.id, row]));
}

export interface ProveedorParaCosto {
  id: string;
  razonSocial: string;
  fechaBaja: Date | null;
}

export async function getProveedorParaCosto(tx: Prisma.TransactionClient, tenantId: string, proveedorId: string): Promise<ProveedorParaCosto | null> {
  return tx.proveedor.findUnique({ where: { id: proveedorId, tenantId }, select: { id: true, razonSocial: true, fechaBaja: true } });
}

export interface ParDrogaProveedor {
  drogaId: string;
  proveedorId: string;
}

export interface CostoProveedorVigenteBloqueado {
  id: string;
  drogaId: string;
  proveedorId: string;
  precioInformado: string;
  unidadPrecioId: string;
  costoUnitario: string;
  alicuotaIva: string;
  precioInformadoConIva: string;
  fechaPrecio: string;
  vigenteDesde: Date;
}

/** Locks vigente rows (`FOR UPDATE`) in `(droga_id, proveedor_id)` order so concurrent imports of overlapping drugs cannot deadlock. */
export async function lockVigentes(tx: Prisma.TransactionClient, tenantId: string, pares: readonly ParDrogaProveedor[]): Promise<CostoProveedorVigenteBloqueado[]> {
  if (pares.length === 0) return [];
  const unicos = [...new Map(pares.map((par) => [`${par.drogaId}|${par.proveedorId}`, par])).values()].sort(
    (a, b) => (a.drogaId < b.drogaId ? -1 : a.drogaId > b.drogaId ? 1 : a.proveedorId < b.proveedorId ? -1 : a.proveedorId > b.proveedorId ? 1 : 0),
  );
  const drogaIds = unicos.map((par) => par.drogaId);
  const proveedorIds = unicos.map((par) => par.proveedorId);
  const rows = await tx.$queryRaw<
    {
      id: string;
      droga_id: string;
      proveedor_id: string;
      precio_informado: string;
      unidad_precio_id: string;
      costo_unitario: string;
      alicuota_iva: string;
      precio_informado_con_iva: string;
      fecha_precio: string;
      vigente_desde: Date;
    }[]
  >`
    SELECT c.id, c.droga_id, c.proveedor_id, c.precio_informado::text AS precio_informado, c.unidad_precio_id,
           c.costo_unitario::text AS costo_unitario, c.alicuota_iva::text AS alicuota_iva,
           c.precio_informado_con_iva::text AS precio_informado_con_iva,
           to_char(c.fecha_precio, 'YYYY-MM-DD') AS fecha_precio, c.vigente_desde
    FROM fsj.costo_proveedor c
    JOIN unnest(${drogaIds}::uuid[], ${proveedorIds}::uuid[]) AS p(droga_id, proveedor_id)
      ON c.droga_id = p.droga_id AND c.proveedor_id = p.proveedor_id
    WHERE c.tenant_id = ${tenantId}::uuid AND c.vigente_hasta IS NULL
    ORDER BY c.droga_id, c.proveedor_id
    FOR UPDATE OF c
  `;
  return rows.map((row) => ({
    id: row.id,
    drogaId: row.droga_id,
    proveedorId: row.proveedor_id,
    precioInformado: row.precio_informado,
    unidadPrecioId: row.unidad_precio_id,
    costoUnitario: row.costo_unitario,
    alicuotaIva: row.alicuota_iva,
    precioInformadoConIva: row.precio_informado_con_iva,
    fechaPrecio: row.fecha_precio,
    vigenteDesde: row.vigente_desde,
  }));
}

export interface CostoProveedorBloqueado extends CostoProveedorVigenteBloqueado {
  vigenteHasta: Date | null;
}

export async function lockCostoPorId(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<CostoProveedorBloqueado | null> {
  const rows = await tx.$queryRaw<
    {
      id: string;
      droga_id: string;
      proveedor_id: string;
      precio_informado: string;
      unidad_precio_id: string;
      costo_unitario: string;
      alicuota_iva: string;
      precio_informado_con_iva: string;
      fecha_precio: string;
      vigente_desde: Date;
      vigente_hasta: Date | null;
    }[]
  >`
    SELECT c.id, c.droga_id, c.proveedor_id, c.precio_informado::text AS precio_informado, c.unidad_precio_id,
           c.costo_unitario::text AS costo_unitario, c.alicuota_iva::text AS alicuota_iva,
           c.precio_informado_con_iva::text AS precio_informado_con_iva, to_char(c.fecha_precio, 'YYYY-MM-DD') AS fecha_precio, c.vigente_desde, c.vigente_hasta
    FROM fsj.costo_proveedor c
    WHERE c.tenant_id = ${tenantId}::uuid AND c.id = ${id}::uuid
    FOR UPDATE OF c
  `;
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    drogaId: row.droga_id,
    proveedorId: row.proveedor_id,
    precioInformado: row.precio_informado,
    unidadPrecioId: row.unidad_precio_id,
    costoUnitario: row.costo_unitario,
    alicuotaIva: row.alicuota_iva,
    precioInformadoConIva: row.precio_informado_con_iva,
    fechaPrecio: row.fecha_precio,
    vigenteDesde: row.vigente_desde,
    vigenteHasta: row.vigente_hasta,
  };
}

/** Closes a vigente row (only post-insert update allowed by INV-CP-001/002); caller must have locked it and pass the replacing version's `vigenteDesde`. */
export async function cerrarVigente(tx: Prisma.TransactionClient, tenantId: string, id: string, instante: Date): Promise<void> {
  await tx.costoProveedor.update({ where: { id, tenantId }, data: { vigenteHasta: instante } });
}

export async function cerrarVigentes(tx: Prisma.TransactionClient, tenantId: string, ids: readonly string[], instante: Date): Promise<void> {
  if (ids.length === 0) return;
  await tx.costoProveedor.updateMany({ where: { tenantId, id: { in: [...ids] } }, data: { vigenteHasta: instante } });
}

export interface NuevoCostoProveedorInput {
  /** Caller-generated `randomUUID` to avoid RETURNING on batch insert. */
  id: string;
  tenantId: string;
  drogaId: string;
  proveedorId: string;
  precioInformado: string;
  unidadPrecioId: string;
  costoUnitario: string;
  alicuotaIva: string;
  precioInformadoConIva: string;
  costoUnitarioConIva: string;
  fechaPrecio: string;
  descripcionProveedor: string | null;
  listaPrecioId: string | null;
  motivo: string | null;
  vigenteDesde: Date;
  creadoPorId: string;
}

/** Keeps each `createMany` bind-parameter count well under Postgres' limit. */
const COSTOS_POR_LOTE = 500;

export async function insertCostosProveedor(tx: Prisma.TransactionClient, inputs: readonly NuevoCostoProveedorInput[]): Promise<void> {
  for (let inicio = 0; inicio < inputs.length; inicio += COSTOS_POR_LOTE) {
    await tx.costoProveedor.createMany({
      data: inputs.slice(inicio, inicio + COSTOS_POR_LOTE).map((input) => ({ ...input, fechaPrecio: fechaADate(input.fechaPrecio) })),
    });
  }
}

export interface NuevaListaPrecioProveedorInput {
  tenantId: string;
  proveedorId: string;
  formato: "XLS" | "XLSX" | "PDF";
  nombreArchivo: string;
  hashSha256: string;
  fechaLista: string;
  filasLeidas: number;
  filasAplicadas: number;
  registradoPorId: string;
}

export async function insertListaPrecioProveedor(tx: Prisma.TransactionClient, input: NuevaListaPrecioProveedorInput): Promise<{ id: string }> {
  return tx.listaPrecioProveedor.create({
    data: { ...input, fechaLista: fechaADate(input.fechaLista) },
    select: { id: true },
  });
}

export async function existeListaConHash(tx: Prisma.TransactionClient, tenantId: string, proveedorId: string, hashSha256: string): Promise<boolean> {
  const row = await tx.listaPrecioProveedor.findFirst({ where: { tenantId, proveedorId, hashSha256 }, select: { id: true } });
  return row !== null;
}

export async function buscarListaPorHash(
  tx: Prisma.TransactionClient,
  tenantId: string,
  proveedorId: string,
  hashSha256: string,
): Promise<{ id: string; registradoEn: Date } | null> {
  return tx.listaPrecioProveedor.findFirst({ where: { tenantId, proveedorId, hashSha256 }, select: { id: true, registradoEn: true } });
}

export async function listDrogasVigentesParaLista(tx: Prisma.TransactionClient, tenantId: string): Promise<DrogaParaLista[]> {
  const rows = await tx.droga.findMany({
    where: { tenantId, fechaBaja: null },
    orderBy: [{ nombre: "asc" }],
    select: { id: true, nombre: true, unidadBaseId: true, unidadBase: { select: { tipoMagnitud: true } } },
  });
  return rows.map((row) => ({ id: row.id, nombre: row.nombre, unidadBaseId: row.unidadBaseId, tipoMagnitud: row.unidadBase.tipoMagnitud }));
}

export async function listAliasesVigentesParaLista(tx: Prisma.TransactionClient, tenantId: string, aliasesNormalizados: readonly string[]): Promise<AliasDroga[]> {
  if (aliasesNormalizados.length === 0) return [];
  return tx.drogaAlias.findMany({
    where: { tenantId, aliasNormalizado: { in: [...new Set(aliasesNormalizados)] }, fechaBaja: null, droga: { fechaBaja: null } },
    select: { aliasNormalizado: true, drogaId: true },
  });
}

/** Checks vigente synonyms and vigente drug names (INV-DRG-002: a synonym can never repeat a drug's name); returns `esNombre: true` for the latter. */
export async function getDrogaAlias(
  tx: Prisma.TransactionClient,
  tenantId: string,
  aliasNormalizado: string,
): Promise<{ id: string; drogaId: string; esNombre?: boolean } | null> {
  const rows = await tx.$queryRaw<{ id: string; droga_id: string; es_nombre: boolean }[]>`
    SELECT id, droga_id, es_nombre FROM (
      SELECT 1 AS orden, a.id, a.droga_id, false AS es_nombre
      FROM fsj.droga_alias a
      JOIN fsj.droga d ON d.tenant_id = a.tenant_id AND d.id = a.droga_id
      WHERE a.tenant_id = ${tenantId}::uuid AND a.alias_normalizado = ${aliasNormalizado}::text AND a.fecha_baja IS NULL AND d.fecha_baja IS NULL
      UNION ALL
      SELECT 2, d.id, d.id, true
      FROM fsj.droga d
      WHERE d.tenant_id = ${tenantId}::uuid AND d.fecha_baja IS NULL AND fsj.normalizar_nombre(d.nombre) = fsj.normalizar_nombre(${aliasNormalizado}::text)
    ) t
    ORDER BY orden
    LIMIT 1
  `;
  const row = rows[0];
  return row ? { id: row.id, drogaId: row.droga_id, esNombre: row.es_nombre } : null;
}

export async function insertDrogaAlias(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; drogaId: string; aliasNormalizado: string; texto: string; creadoPorId: string },
): Promise<{ id: string }> {
  return tx.drogaAlias.create({ data: input, select: { id: true } });
}

export async function listUnidadesParaLista(tx: Prisma.TransactionClient): Promise<UnidadParaLista[]> {
  const rows = await tx.unidadMedida.findMany({
    orderBy: [{ tipoMagnitud: "asc" }, { factorABase: "desc" }, { codigo: "asc" }],
    select: { id: true, codigo: true, simbolo: true, tipoMagnitud: true, factorABase: true, fechaBaja: true },
  });
  return rows.map((row) => ({
    id: row.id,
    codigo: row.codigo,
    simbolo: row.simbolo,
    tipoMagnitud: row.tipoMagnitud,
    factorABase: row.factorABase.toFixed(),
    vigente: row.fechaBaja === null,
  }));
}

export async function getCostosVigentesDeProveedor(tx: Prisma.TransactionClient, tenantId: string, proveedorId: string): Promise<VigenteParaLista[]> {
  const rows = await tx.costoProveedor.findMany({
    where: { tenantId, proveedorId, vigenteHasta: null },
    orderBy: [{ drogaId: "asc" }],
    select: {
      id: true,
      drogaId: true,
      precioInformado: true,
      unidadPrecioId: true,
      costoUnitario: true,
      fechaPrecio: true,
      alicuotaIva: true,
      unidadPrecio: { select: { simbolo: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    drogaId: row.drogaId,
    precioInformado: row.precioInformado.toFixed(),
    unidadPrecioId: row.unidadPrecioId,
    unidadPrecioSimbolo: row.unidadPrecio.simbolo,
    costoUnitario: row.costoUnitario.toFixed(),
    fechaPrecio: isoDate(row.fechaPrecio),
    alicuotaIva: row.alicuotaIva.toFixed(),
  }));
}

/** Reads `fsj.parametro` directly (modules cannot import another module's infrastructure), falling back to `ALICUOTA_IVA_POR_DEFECTO` when missing/unreadable (R7a). */
export async function getAlicuotaIvaPorDefecto(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const row = await tx.parametro.findUnique({ where: { tenantId_clave: { tenantId, clave: "alicuota_iva_porcentaje" } }, select: { valor: true } });
  return parsearAlicuotaIva(row?.valor) ?? ALICUOTA_IVA_POR_DEFECTO;
}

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

export interface ListListasPrecioFilter {
  proveedorId?: string;
  fechaDesde?: string;
  fechaHasta?: string;
  page: number;
  pageSize: number;
}

export interface ListaPrecioListItem {
  id: string;
  proveedorId: string;
  proveedorRazonSocial: string;
  formato: string;
  nombreArchivo: string;
  fechaLista: string;
  filasLeidas: number;
  filasAplicadas: number;
  registradoPorNombre: string;
  registradoPorApellido: string;
  registradoEn: Date;
}

export interface ListListasPrecioResult {
  items: ListaPrecioListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export async function listListasPrecio(tx: Prisma.TransactionClient, tenantId: string, filter: ListListasPrecioFilter): Promise<ListListasPrecioResult> {
  const where: Prisma.ListaPrecioProveedorWhereInput = { tenantId };
  if (filter.proveedorId) where.proveedorId = filter.proveedorId;
  if (filter.fechaDesde || filter.fechaHasta) {
    where.fechaLista = {
      ...(filter.fechaDesde ? { gte: fechaADate(filter.fechaDesde) } : {}),
      ...(filter.fechaHasta ? { lte: fechaADate(filter.fechaHasta) } : {}),
    };
  }

  const total = await tx.listaPrecioProveedor.count({ where });
  const rows = await tx.listaPrecioProveedor.findMany({
    where,
    orderBy: [{ registradoEn: "desc" }, { id: "asc" }],
    skip: (filter.page - 1) * filter.pageSize,
    take: filter.pageSize,
    select: {
      id: true,
      proveedorId: true,
      formato: true,
      nombreArchivo: true,
      fechaLista: true,
      filasLeidas: true,
      filasAplicadas: true,
      registradoEn: true,
      proveedor: { select: { razonSocial: true } },
      registradoPor: { select: { nombre: true, apellido: true } },
    },
  });

  return {
    items: rows.map((row) => ({
      id: row.id,
      proveedorId: row.proveedorId,
      proveedorRazonSocial: row.proveedor.razonSocial,
      formato: row.formato,
      nombreArchivo: row.nombreArchivo,
      fechaLista: isoDate(row.fechaLista),
      filasLeidas: row.filasLeidas,
      filasAplicadas: row.filasAplicadas,
      registradoPorNombre: row.registradoPor.nombre,
      registradoPorApellido: row.registradoPor.apellido,
      registradoEn: row.registradoEn,
    })),
    total,
    page: filter.page,
    pageSize: filter.pageSize,
  };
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
