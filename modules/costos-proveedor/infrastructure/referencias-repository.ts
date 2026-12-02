import { Prisma } from "@/generated/prisma/client";
import { ALICUOTA_IVA_POR_DEFECTO, parsearAlicuotaIva } from "../domain/costo-proveedor";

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

/** Reads `fsj.parametro` directly (modules cannot import another module's infrastructure), falling back to `ALICUOTA_IVA_POR_DEFECTO` when missing/unreadable (R7a). */
export async function getAlicuotaIvaPorDefecto(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const row = await tx.parametro.findUnique({ where: { tenantId_clave: { tenantId, clave: "alicuota_iva_porcentaje" } }, select: { valor: true } });
  return parsearAlicuotaIva(row?.valor) ?? ALICUOTA_IVA_POR_DEFECTO;
}
