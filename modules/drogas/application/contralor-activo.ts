/**
 * Whether the tenant's contralor digital is activo: when true, creating or converting a controlled droga requires its
 * manual libro saldo de apertura (openspec/specs/existencia-inicial/spec.md R12).
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { contralorActivoEnTx } from "@/modules/libro/application/registrar-apertura-contralor";

export const contralorActivoParaDrogaQuery = defineQuery({
  name: "drogas.contralor-activo",
  permiso: "drogas.editar",
  input: z.object({}),
  handler: async ({ tx, session }) => contralorActivoEnTx(tx, session.tenantId),
});

export async function contralorActivoParaDroga(): Promise<boolean> {
  return contralorActivoParaDrogaQuery.execute({});
}

/** Alta twin of `contralorActivoParaDroga`: a role may hold `drogas.crear` without `drogas.editar`. */
export const contralorActivoParaAltaDrogaQuery = defineQuery({
  name: "drogas.contralor-activo.alta",
  permiso: "drogas.crear",
  input: z.object({}),
  handler: async ({ tx, session }) => contralorActivoEnTx(tx, session.tenantId),
});

export async function contralorActivoParaAltaDroga(): Promise<boolean> {
  return contralorActivoParaAltaDrogaQuery.execute({});
}
