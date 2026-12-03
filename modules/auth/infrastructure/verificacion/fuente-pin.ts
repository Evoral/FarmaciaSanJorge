import type { Prisma } from "@/generated/prisma/client";
import { OPERADOR_ELEGIBLE } from "./operador-elegible";

/**
 * Eligible empleados for a cuenta de sector (`identificadorPorCodigo`); a blocked PIN still counts since it is only an identifier there.
 * Never exposes hashes outside `modules/auth`.
 */
export async function loadPinHashesDeOperadores(tx: Prisma.TransactionClient, tenantId: string): Promise<{ id: string; pinHash: string }[]> {
  const rows = await tx.usuario.findMany({
    where: { tenantId, ...OPERADOR_ELEGIBLE, pinHash: { not: null } },
    select: { id: true, pinHash: true },
  });
  return rows.flatMap((row) => (row.pinHash ? [{ id: row.id, pinHash: row.pinHash }] : []));
}

/**
 * Acquires a per-tenant advisory lock so concurrent PIN updates serialize and cannot pick the same PIN.
 * Never exposes hashes outside PIN uniqueness checks.
 */
export async function loadPinHashesDeOtros(tx: Prisma.TransactionClient, tenantId: string, usuarioId: string): Promise<string[]> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('fsj.pin:' || ${tenantId}::text))`;
  const rows = await tx.usuario.findMany({
    where: { tenantId, id: { not: usuarioId }, pinHash: { not: null } },
    select: { pinHash: true },
  });
  return rows.flatMap((row) => (row.pinHash ? [row.pinHash] : []));
}
