/**
 * Tenant brand for the navbar (openspec/specs/logo-farmacia/spec.md). `logoSrc`
 * includes `?v=logoActualizadoEn` for immutable caching; `auth.login` is used
 * because every role holds it and sees the navbar.
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { getLogoTenant as getLogoTenantRow, getMarcaTenant as getMarcaTenantRow } from "../infrastructure/tenant-repository";
import type { LogoTenant } from "../infrastructure/tenant-repository";

export const LOGO_TENANT_PATH = "/api/farmacia/logo";

export interface MarcaTenantVista {
  nombre: string;
  logoSrc: string | null;
}

export const getMarcaTenantQuery = defineQuery({
  name: "farmacia.getMarca",
  permiso: "auth.login",
  input: z.object({}),
  handler: async ({ tx, session }): Promise<MarcaTenantVista | null> => {
    const marca = await getMarcaTenantRow(tx, session.tenantId);
    if (!marca) return null;
    return {
      nombre: marca.nombre,
      logoSrc: marca.logoActualizadoEn ? `${LOGO_TENANT_PATH}?v=${marca.logoActualizadoEn.getTime()}` : null,
    };
  },
});

export async function getMarcaTenant(): Promise<MarcaTenantVista | null> {
  return getMarcaTenantQuery.execute({});
}

export const getLogoTenantQuery = defineQuery({
  name: "farmacia.getLogo",
  permiso: "auth.login",
  input: z.object({}),
  handler: async ({ tx, session }) => getLogoTenantRow(tx, session.tenantId),
});

export async function getLogoTenant(): Promise<LogoTenant | null> {
  return getLogoTenantQuery.execute({});
}
