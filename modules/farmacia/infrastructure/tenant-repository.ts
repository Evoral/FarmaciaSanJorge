/**
 * `fsj.tenant` has no `tenant_id` column or RLS (it is the tenant root);
 * queries filter by `id` and DB grants restrict `fsj_app` updates to the session's tenant.
 */
import type { Prisma } from "@/generated/prisma/client";

export interface TenantDetalle {
  id: string;
  razonSocial: string;
  nombreFantasia: string | null;
  cuit: string;
  domicilio: string | null;
  matriculaFarmacia: string | null;
  telefonoFijo: string | null;
  telefonoCelular: string | null;
  zonaHoraria: string;
  fechaBaja: Date | null;
  fechaActivacionContralor: Date | null;
  creadoEn: Date;
}

export async function getTenantDetalle(tx: Prisma.TransactionClient, tenantId: string): Promise<TenantDetalle | null> {
  const row = await tx.tenant.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      razonSocial: true,
      nombreFantasia: true,
      cuit: true,
      domicilio: true,
      matriculaFarmacia: true,
      telefonoFijo: true,
      telefonoCelular: true,
      zonaHoraria: true,
      fechaBaja: true,
      fechaActivacionContralor: true,
      creadoEn: true,
    },
  });
  return row;
}

export interface DatosEditablesTenant {
  razonSocial: string;
  nombreFantasia: string | null;
  domicilio: string | null;
  matriculaFarmacia: string | null;
  telefonoFijo: string | null;
  telefonoCelular: string | null;
  /** Omitted = unchanged. */
  cuit?: string;
}

export async function updateDatosEditablesTenant(
  tx: Prisma.TransactionClient,
  tenantId: string,
  datos: DatosEditablesTenant,
): Promise<void> {
  await tx.tenant.update({
    where: { id: tenantId },
    data: {
      razonSocial: datos.razonSocial,
      nombreFantasia: datos.nombreFantasia,
      domicilio: datos.domicilio,
      matriculaFarmacia: datos.matriculaFarmacia,
      telefonoFijo: datos.telefonoFijo,
      telefonoCelular: datos.telefonoCelular,
      ...(datos.cuit !== undefined ? { cuit: datos.cuit } : {}),
    },
  });
}

/** Navbar brand metadata without loading logo bytes. */
export interface MarcaTenant {
  nombre: string;
  logoTipo: string | null;
  logoActualizadoEn: Date | null;
}

export async function getMarcaTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<MarcaTenant | null> {
  const row = await tx.tenant.findUnique({
    where: { id: tenantId },
    select: { razonSocial: true, nombreFantasia: true, logoTipo: true, logoActualizadoEn: true },
  });
  if (!row) return null;
  return { nombre: row.nombreFantasia ?? row.razonSocial, logoTipo: row.logoTipo, logoActualizadoEn: row.logoActualizadoEn };
}

export interface LogoTenant {
  bytes: Uint8Array<ArrayBuffer>;
  tipo: string;
}

export async function getLogoTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<LogoTenant | null> {
  const row = await tx.tenant.findUnique({ where: { id: tenantId }, select: { logo: true, logoTipo: true } });
  if (!row?.logo || !row.logoTipo) return null;
  return { bytes: new Uint8Array(row.logo), tipo: row.logoTipo };
}

export async function updateLogoTenant(
  tx: Prisma.TransactionClient,
  tenantId: string,
  logo: { bytes: Uint8Array<ArrayBuffer>; tipo: string; actualizadoEn: Date } | null,
): Promise<void> {
  await tx.tenant.update({
    where: { id: tenantId },
    data: logo ? { logo: logo.bytes, logoTipo: logo.tipo, logoActualizadoEn: logo.actualizadoEn } : { logo: null, logoTipo: null, logoActualizadoEn: null },
  });
}
