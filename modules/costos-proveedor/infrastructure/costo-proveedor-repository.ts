/**
 * Prisma-backed repository for `fsj.costo_proveedor` and `fsj.lista_precio_proveedor` (openspec/specs/costos-proveedor/spec.md).
 * Partial unique index `costo_proveedor_una_vigente_por_par` guards concurrent inserts when a pair has no existing vigente row to lock.
 */
import { Prisma } from "@/generated/prisma/client";
import { fechaADate } from "./fechas-sql";

export { ahoraServidor } from "@/shared/db/ahora-servidor";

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
