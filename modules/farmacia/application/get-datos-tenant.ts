import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { NotFoundError } from "@/shared/errors";
import { getTenantDetalle } from "../infrastructure/tenant-repository";
import type { TenantDetalle } from "../infrastructure/tenant-repository";

const getDatosTenantInput = z.object({});

export type DatosTenant = TenantDetalle;

export const getDatosTenantQuery = defineQuery({
  name: "farmacia.getDatosTenant",
  permiso: "config.ver",
  input: getDatosTenantInput,
  handler: async ({ tx, session }) => {
    const tenant = await getTenantDetalle(tx, session.tenantId);
    if (!tenant) {
      throw new NotFoundError("No se encontró la farmacia.");
    }
    return tenant;
  },
});

export async function getDatosTenant(): Promise<DatosTenant> {
  return getDatosTenantQuery.execute({});
}
