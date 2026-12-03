import type { Prisma } from "@/generated/prisma/client";
import type { FuenteDeCodigos } from "../../application/verificacion/identificacion-por-codigo";

/**
 * Eligible empleados for a cuenta de sector (`identificadorPorCodigo`); a blocked PIN still counts since it is only an identifier there.
 * Never exposes hashes outside `modules/auth`.
 */
export async function loadPinHashesDeOperadores(tx: Prisma.TransactionClient, tenantId: string): Promise<{ id: string; pinHash: string }[]> {
  const rows = await tx.usuario.findMany({
    where: { tenantId, estado: "ACTIVO", esSector: false, esTecnico: false, pinHash: { not: null }, debeCambiarPassword: false },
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

export const fuentePin: FuenteDeCodigos = {
  async candidatos(tx, tenantId) {
    const rows = await loadPinHashesDeOperadores(tx, tenantId);
    return rows.map((row) => ({ usuarioId: row.id, hash: row.pinHash }));
  },
  hashesDeOtros: loadPinHashesDeOtros,
};
