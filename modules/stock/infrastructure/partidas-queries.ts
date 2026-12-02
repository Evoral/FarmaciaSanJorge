import { Prisma } from "@/generated/prisma/client";
import type { OrigenPartida } from "@/generated/prisma/enums";
import { rangoDeJornadas } from "@/shared/time/jornada";
import { etiquetaSinProveedor } from "@/shared/labels/enum-labels";
import type { BusquedaFactura } from "../domain/busqueda-factura";
import { reservadoPorPartida } from "./partida-repository";
import { getZonaHorariaTenant, jornadaActualTenant } from "./referencias-repository";

export interface PartidaListItem {
  id: string;
  lote: string;
  proveedorId: string | null;
  proveedorRazonSocial: string;
  costoUnitario: string;
  cantidadInicial: string;
  cantidadDisponible: string;
  /** Of `cantidadDisponible` (the physical saldo), what preparaciones INICIADA reserved; informational. */
  cantidadReservada: string;
  fechaIngreso: Date;
  /** The ORIGINAL expiry printed on the lot; `null` = does not expire. */
  fechaVencimiento: Date | null;
  /** The vencimiento VIGENTE: the latest reanálisis, else `fechaVencimiento`. Every expiry decision uses this one. */
  fechaVencimientoVigente: Date | null;
  fechaApertura: Date | null;
  potenciaDeclarada: string | null;
  actividadDeclarada: string | null;
}

export interface ListPartidasDrogaFilter {
  tenantId: string;
  drogaId: string;
  soloConSaldo?: boolean;
  soloVencidas?: boolean;
  page: number;
  pageSize: number;
}

export interface ListPartidasDrogaResult {
  /** The droga the partidas belong to (its quantities are all in its unidad base); `null` if it does not exist in this tenant. */
  droga: { nombre: string; unidadBaseId: string; unidadBaseSimbolo: string; clase: string } | null;
  items: PartidaListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export async function listPartidasDeDroga(tx: Prisma.TransactionClient, filter: ListPartidasDrogaFilter): Promise<ListPartidasDrogaResult> {
  const where: Prisma.PartidaWhereInput = { tenantId: filter.tenantId, drogaId: filter.drogaId };
  if (filter.soloConSaldo) where.cantidadDisponible = { gt: 0 };
  if (filter.soloVencidas) {
    const jornada = await jornadaActualTenant(tx, filter.tenantId);
    where.fechaVencimientoVigente = { lt: new Date(`${jornada}T00:00:00Z`) };
  }

  const skip = (filter.page - 1) * filter.pageSize;
  const droga = await tx.droga.findUnique({
    where: { id: filter.drogaId, tenantId: filter.tenantId },
    select: { nombre: true, unidadBaseId: true, clase: true, unidadBase: { select: { simbolo: true } } },
  });
  const total = await tx.partida.count({ where });
  const rows = await tx.partida.findMany({
    where,
    orderBy: [{ fechaVencimientoVigente: "asc" }],
    skip,
    take: filter.pageSize,
    select: {
      id: true,
      lote: true,
      proveedorId: true,
      costoUnitario: true,
      cantidadInicial: true,
      cantidadDisponible: true,
      fechaIngreso: true,
      fechaVencimiento: true,
      fechaVencimientoVigente: true,
      fechaApertura: true,
      potenciaDeclarada: true,
      actividadDeclarada: true,
      origen: true,
      proveedor: { select: { razonSocial: true } },
    },
  });

  const reservado = await reservadoPorPartida(tx, filter.tenantId, rows.map((row) => row.id));

  return {
    droga: droga ? { nombre: droga.nombre, unidadBaseId: droga.unidadBaseId, unidadBaseSimbolo: droga.unidadBase.simbolo, clase: droga.clase } : null,
    items: rows.map((row) => ({
      id: row.id,
      lote: row.lote,
      proveedorId: row.proveedorId,
      proveedorRazonSocial: row.proveedor?.razonSocial ?? etiquetaSinProveedor(row.origen),
      costoUnitario: row.costoUnitario.toString(),
      cantidadInicial: row.cantidadInicial.toString(),
      cantidadDisponible: row.cantidadDisponible.toString(),
      cantidadReservada: reservado.get(row.id) ?? "0",
      fechaIngreso: row.fechaIngreso,
      fechaVencimiento: row.fechaVencimiento,
      fechaVencimientoVigente: row.fechaVencimientoVigente,
      fechaApertura: row.fechaApertura,
      potenciaDeclarada: row.potenciaDeclarada?.toString() ?? null,
      actividadDeclarada: row.actividadDeclarada?.toString() ?? null,
    })),
    total,
    page: filter.page,
    pageSize: filter.pageSize,
  };
}

// ============================================================================
// `/partidas` (openspec/specs/historial-partidas/spec.md): every partida of the
// tenant, across all drogas (insumos included: they are drogas with another
// `clase`), newest ingreso first. Agotadas included unless `soloConSaldo`.
// ============================================================================

export interface PartidaHistorialItem {
  id: string;
  lote: string;
  drogaId: string;
  drogaNombre: string;
  /** The droga unidad base -- every quantity of the partida is recorded in it. */
  unidadBaseId: string;
  unidadBaseSimbolo: string;
  proveedorId: string | null;
  proveedorRazonSocial: string;
  cantidadInicial: string;
  cantidadDisponible: string;
  fechaIngreso: Date;
  /** The ORIGINAL expiry printed on the lot; `null` = does not expire. */
  fechaVencimiento: Date | null;
  /** The vencimiento VIGENTE. Every expiry decision uses this one. */
  fechaVencimientoVigente: Date | null;
  fechaApertura: Date | null;
  origen: OrigenPartida;
  /** Declared purity (percent), `null` = 100 %. A dilución's is its concentration. */
  potenciaDeclarada: string | null;
  /** Declared activity (U.I./g), exclusive with `potenciaDeclarada`. */
  actividadDeclarada: string | null;
}

export interface ListPartidasHistorialFilter {
  tenantId: string;
  drogaId?: string;
  proveedorId?: string;
  lote?: string;
  /** The supplier invoice the lot was imported from (`comprobante_compra`): numero "contains", puntoVenta exact when given. */
  factura?: BusquedaFactura;
  /** YYYY-MM-DD jornada in the tenant's time zone (inclusive) -- `fecha_ingreso` is a timestamptz. */
  desde?: string;
  hasta?: string;
  soloConSaldo?: boolean;
  soloVencidas?: boolean;
  soloElaboradas?: boolean;
  page: number;
  pageSize: number;
}

export interface ListPartidasHistorialResult {
  items: PartidaHistorialItem[];
  total: number;
  page: number;
  pageSize: number;
  /** For showing `fechaIngreso` as the farmacia's calendar day. */
  zonaHoraria: string;
  /** The filtered droga's name (for the autocomplete), `null` without a droga filter or when it does not exist in this tenant. */
  droga: { id: string; nombre: string } | null;
  /** Every proveedor that has at least one partida of this tenant (dados de baja included: it is a history), by razón social. */
  proveedores: { id: string; razonSocial: string }[];
}

export async function listPartidasHistorial(tx: Prisma.TransactionClient, filter: ListPartidasHistorialFilter): Promise<ListPartidasHistorialResult> {
  const zonaHoraria = await getZonaHorariaTenant(tx, filter.tenantId);
  const where: Prisma.PartidaWhereInput = { tenantId: filter.tenantId };
  if (filter.drogaId) where.drogaId = filter.drogaId;
  if (filter.proveedorId) where.proveedorId = filter.proveedorId;
  if (filter.lote) where.lote = { contains: filter.lote, mode: "insensitive" };
  if (filter.factura) {
    where.comprobanteCompra = {
      numero: { contains: filter.factura.numero },
      ...(filter.factura.puntoVenta ? { puntoVenta: filter.factura.puntoVenta } : {}),
    };
  }
  if (filter.soloConSaldo) where.cantidadDisponible = { gt: 0 };
  if (filter.soloElaboradas) where.origen = "ELABORACION_PROPIA";
  if (filter.soloVencidas) {
    const jornada = await jornadaActualTenant(tx, filter.tenantId);
    where.fechaVencimientoVigente = { lt: new Date(`${jornada}T00:00:00Z`) };
  }
  if (filter.desde || filter.hasta) {
    // Calendar days in the pharmacy's time zone, not UTC (same rule as the kardex).
    const { desde, hastaExclusivo } = rangoDeJornadas(filter.desde, filter.hasta, zonaHoraria);
    where.fechaIngreso = {
      ...(desde ? { gte: desde } : {}),
      ...(hastaExclusivo ? { lt: hastaExclusivo } : {}),
    };
  }

  const skip = (filter.page - 1) * filter.pageSize;
  const total = await tx.partida.count({ where });
  const rows = await tx.partida.findMany({
    where,
    orderBy: [{ fechaIngreso: "desc" }, { id: "desc" }],
    skip,
    take: filter.pageSize,
    select: {
      id: true,
      lote: true,
      drogaId: true,
      proveedorId: true,
      cantidadInicial: true,
      cantidadDisponible: true,
      fechaIngreso: true,
      fechaVencimiento: true,
      fechaVencimientoVigente: true,
      fechaApertura: true,
      origen: true,
      potenciaDeclarada: true,
      actividadDeclarada: true,
      droga: { select: { nombre: true, unidadBaseId: true, unidadBase: { select: { simbolo: true } } } },
      proveedor: { select: { razonSocial: true } },
    },
  });
  const droga = filter.drogaId
    ? await tx.droga.findUnique({ where: { id: filter.drogaId, tenantId: filter.tenantId }, select: { id: true, nombre: true } })
    : null;
  const proveedores = await tx.proveedor.findMany({
    where: { tenantId: filter.tenantId, partidas: { some: {} } },
    orderBy: [{ razonSocial: "asc" }, { id: "asc" }],
    select: { id: true, razonSocial: true },
  });

  return {
    items: rows.map((row) => ({
      id: row.id,
      lote: row.lote,
      drogaId: row.drogaId,
      drogaNombre: row.droga.nombre,
      unidadBaseId: row.droga.unidadBaseId,
      unidadBaseSimbolo: row.droga.unidadBase.simbolo,
      proveedorId: row.proveedorId,
      proveedorRazonSocial: row.proveedor?.razonSocial ?? etiquetaSinProveedor(row.origen),
      cantidadInicial: row.cantidadInicial.toString(),
      cantidadDisponible: row.cantidadDisponible.toString(),
      fechaIngreso: row.fechaIngreso,
      fechaVencimiento: row.fechaVencimiento,
      fechaVencimientoVigente: row.fechaVencimientoVigente,
      fechaApertura: row.fechaApertura,
      origen: row.origen,
      potenciaDeclarada: row.potenciaDeclarada?.toString() ?? null,
      actividadDeclarada: row.actividadDeclarada?.toString() ?? null,
    })),
    total,
    page: filter.page,
    pageSize: filter.pageSize,
    zonaHoraria,
    droga,
    proveedores,
  };
}
