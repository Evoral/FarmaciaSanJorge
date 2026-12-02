import type { Prisma } from "@/generated/prisma/client";

export async function jornadaActualTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const rows = await tx.$queryRaw<{ jornada: string }[]>`
    SELECT fsj.jornada_actual(${tenantId}::uuid)::text AS jornada
  `;
  if (!rows[0]) throw new Error(`jornadaActualTenant: no row for tenant ${tenantId}`);
  return rows[0].jornada;
}

/** Defaults to 0 (only the day after is on time), mirroring `fsj.cierre_diario_calcular_fuera_de_termino`'s `COALESCE`. */
export async function getPlazoFirmaDias(tx: Prisma.TransactionClient, tenantId: string): Promise<number> {
  const row = await tx.parametro.findUnique({
    where: { tenantId_clave: { tenantId, clave: "plazo_firma_dias" } },
    select: { valor: true },
  });
  if (!row) return 0;
  const parsed = Number.parseInt(row.valor, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export interface TenantDatosComprobante {
  razonSocial: string;
  nombreFantasia: string | null;
  matriculaFarmacia: string | null;
  domicilio: string | null;
  cuit: string;
}

export async function getTenantDatosComprobante(tx: Prisma.TransactionClient, tenantId: string): Promise<TenantDatosComprobante> {
  return tx.tenant.findUniqueOrThrow({
    where: { id: tenantId },
    select: { razonSocial: true, nombreFantasia: true, matriculaFarmacia: true, domicilio: true, cuit: true },
  });
}
