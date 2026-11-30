import type { Prisma } from "@/generated/prisma/client";

export interface ParametroRow {
  clave: string;
  tipo: string;
  valor: string;
  descripcion: string | null;
  actualizadoEn: Date;
}

export async function listParametrosTenant(
  tx: Prisma.TransactionClient,
  tenantId: string,
  claves: readonly string[],
): Promise<ParametroRow[]> {
  return tx.parametro.findMany({
    where: { tenantId, clave: { in: [...claves] } },
    select: { clave: true, tipo: true, valor: true, descripcion: true, actualizadoEn: true },
  });
}

export async function getParametroTenant(tx: Prisma.TransactionClient, tenantId: string, clave: string): Promise<ParametroRow | null> {
  return tx.parametro.findUnique({
    where: { tenantId_clave: { tenantId, clave } },
    select: { clave: true, tipo: true, valor: true, descripcion: true, actualizadoEn: true },
  });
}

export interface ActualizarParametroInput {
  tenantId: string;
  clave: string;
  valor: string;
}

/** `fsj_app` only has column-level UPDATE on (valor, descripcion, actualizado_en) in `fsj.parametro`. */
export async function updateParametroValor(tx: Prisma.TransactionClient, input: ActualizarParametroInput): Promise<void> {
  await tx.parametro.update({
    where: { tenantId_clave: { tenantId: input.tenantId, clave: input.clave } },
    data: { valor: input.valor, actualizadoEn: new Date() },
  });
}
