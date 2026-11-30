/**
 * INV-PR-001: `lockReglaAbierta` takes `SELECT ... FOR UPDATE` on the open row so concurrent
 * `guardarReglaPrecio` calls serialize before deciding to close it and insert a new version.
 */
import type { Prisma } from "@/generated/prisma/client";

export interface TramoGuardado {
  costoHasta: string | null;
  margen: string;
}

const TRAMOS_SELECT = { orderBy: { orden: "asc" }, select: { costoHasta: true, margen: true } } as const;

function mapTramos(rows: { costoHasta: Prisma.Decimal | null; margen: Prisma.Decimal }[]): TramoGuardado[] {
  return rows.map((t) => ({ costoHasta: t.costoHasta === null ? null : t.costoHasta.toString(), margen: t.margen.toString() }));
}

export interface ReglaAbierta {
  id: string;
  precioMinimo: string;
  tramos: TramoGuardado[];
  vigenteDesde: Date;
}

export async function lockReglaAbierta(tx: Prisma.TransactionClient, tenantId: string): Promise<ReglaAbierta | null> {
  const rows = await tx.$queryRaw<{ id: string; precio_minimo: string; vigente_desde: Date }[]>`
    SELECT id, precio_minimo::text, vigente_desde
    FROM fsj.regla_precio
    WHERE tenant_id = ${tenantId}::uuid AND vigente_hasta IS NULL
    FOR UPDATE
  `;
  const row = rows[0];
  if (!row) return null;
  // Tramos are immutable (forbid_update_delete), so no lock is needed on them.
  const tramos = await tx.reglaPrecioTramo.findMany({ where: { tenantId, reglaPrecioId: row.id }, ...TRAMOS_SELECT });
  return { id: row.id, precioMinimo: row.precio_minimo, tramos: mapTramos(tramos), vigenteDesde: row.vigente_desde };
}

// Server-side "now" so closed `vigente_hasta` matches new `vigente_desde` exactly.
export { ahoraServidor } from "@/shared/db/ahora-servidor";

/** INV-PR-001: must be called with the `id` just locked by `lockReglaAbierta` in the same tx. */
export async function cerrarReglaAbierta(tx: Prisma.TransactionClient, tenantId: string, id: string, vigenteHasta: Date): Promise<void> {
  await tx.reglaPrecio.update({
    where: { id, tenantId },
    data: { vigenteHasta },
  });
}

export interface NuevaReglaPrecioInput {
  tenantId: string;
  precioMinimo: string;
  tramos: readonly TramoGuardado[];
  vigenteDesde: Date;
  creadoPorId: string;
}

/** Leaves deprecated `margen` NULL; DB re-checks tramos at COMMIT (INV-PR-002). */
export async function insertReglaPrecio(
  tx: Prisma.TransactionClient,
  input: NuevaReglaPrecioInput,
): Promise<{ id: string; precioMinimo: string; tramos: TramoGuardado[]; vigenteDesde: Date }> {
  const row = await tx.reglaPrecio.create({
    data: {
      tenantId: input.tenantId,
      precioMinimo: input.precioMinimo,
      vigenteDesde: input.vigenteDesde,
      creadoPorId: input.creadoPorId,
    },
    select: { id: true, precioMinimo: true, vigenteDesde: true },
  });
  await tx.reglaPrecioTramo.createMany({
    data: input.tramos.map((t, i) => ({
      tenantId: input.tenantId,
      reglaPrecioId: row.id,
      orden: i + 1,
      costoHasta: t.costoHasta,
      margen: t.margen,
    })),
  });
  const tramos = await tx.reglaPrecioTramo.findMany({ where: { tenantId: input.tenantId, reglaPrecioId: row.id }, ...TRAMOS_SELECT });
  return { id: row.id, precioMinimo: row.precioMinimo.toString(), tramos: mapTramos(tramos), vigenteDesde: row.vigenteDesde };
}

export interface ReglaVigente {
  id: string;
  precioMinimo: string;
  tramos: TramoGuardado[];
  vigenteDesde: Date;
  creadoPorNombre: string;
  creadoPorApellido: string;
}

export async function getReglaVigente(tx: Prisma.TransactionClient, tenantId: string): Promise<ReglaVigente | null> {
  const row = await tx.reglaPrecio.findFirst({
    where: { tenantId, vigenteHasta: null },
    select: {
      id: true,
      precioMinimo: true,
      vigenteDesde: true,
      creadoPor: { select: { nombre: true, apellido: true } },
      tramos: TRAMOS_SELECT,
    },
  });
  if (!row) return null;
  return {
    id: row.id,
    precioMinimo: row.precioMinimo.toString(),
    tramos: mapTramos(row.tramos),
    vigenteDesde: row.vigenteDesde,
    creadoPorNombre: row.creadoPor.nombre,
    creadoPorApellido: row.creadoPor.apellido,
  };
}

export interface ReglaHistorialItem {
  id: string;
  precioMinimo: string;
  tramos: TramoGuardado[];
  vigenteDesde: Date;
  vigenteHasta: Date | null;
  creadoPorNombre: string;
  creadoPorApellido: string;
}

export async function listHistorialReglas(tx: Prisma.TransactionClient, tenantId: string): Promise<ReglaHistorialItem[]> {
  const rows = await tx.reglaPrecio.findMany({
    where: { tenantId },
    orderBy: { vigenteDesde: "desc" },
    select: {
      id: true,
      precioMinimo: true,
      vigenteDesde: true,
      vigenteHasta: true,
      creadoPor: { select: { nombre: true, apellido: true } },
      tramos: TRAMOS_SELECT,
    },
  });
  return rows.map((row) => ({
    id: row.id,
    precioMinimo: row.precioMinimo.toString(),
    tramos: mapTramos(row.tramos),
    vigenteDesde: row.vigenteDesde,
    vigenteHasta: row.vigenteHasta,
    creadoPorNombre: row.creadoPor.nombre,
    creadoPorApellido: row.creadoPor.apellido,
  }));
}
