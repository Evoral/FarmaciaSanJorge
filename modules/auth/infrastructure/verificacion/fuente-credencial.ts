import type { Prisma } from "@/generated/prisma/client";
import { OPERADOR_ELEGIBLE } from "./operador-elegible";

/**
 * Eligible empleados for a cuenta de sector (`fsj.credencial_operador`), enforcing the same S7 gate as the PIN.
 * Never exposes hashes outside `modules/auth`.
 */
export async function loadCredencialHashesDeOperadores(
  tx: Prisma.TransactionClient,
  tenantId: string,
  metodo: string,
): Promise<{ usuarioId: string; hash: string }[]> {
  return tx.credencialOperador.findMany({
    where: { tenantId, metodo, usuario: { tenantId, ...OPERADOR_ELEGIBLE } },
    select: { usuarioId: true, hash: true },
  });
}

/**
 * Acquires a per-(tenant, metodo) advisory lock so concurrent enrollments serialize and cannot pick the same code.
 * Never exposes hashes outside uniqueness checks.
 */
export async function loadCredencialHashesDeOtros(
  tx: Prisma.TransactionClient,
  tenantId: string,
  usuarioId: string,
  metodo: string,
): Promise<string[]> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('fsj.credencial:' || ${metodo}::text || ':' || ${tenantId}::text))`;
  const rows = await tx.credencialOperador.findMany({
    where: { tenantId, metodo, usuarioId: { not: usuarioId } },
    select: { hash: true },
  });
  return rows.map((row) => row.hash);
}
