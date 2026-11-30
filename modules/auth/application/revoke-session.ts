/** Revokes sessions by setting `revocada_en` (never `DELETE`, preserving the audit trail). */
import type { Prisma } from "@/generated/prisma/client";
import { withTenantTransaction } from "@/shared/db/transaction";
import { revokeSesion, revokeAllSesionesForUsuario } from "../infrastructure/session-repository";

export async function revokeSession(tenantId: string, sesionId: string, now: Date = new Date()): Promise<void> {
  await withTenantTransaction(tenantId, (tx) => revokeSesion(tx, sesionId, now));
}

export async function revokeAllSessionsForUser(tenantId: string, usuarioId: string, now: Date = new Date()): Promise<number> {
  return withTenantTransaction(tenantId, (tx) => revokeAllSesionesForUsuario(tx, tenantId, usuarioId, now));
}

/** Re-exported for other modules to revoke sessions inside their own transaction (Prisma transactions cannot nest). */
export async function revokeAllSesionesForUsuarioInTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  usuarioId: string,
  now: Date,
): Promise<number> {
  return revokeAllSesionesForUsuario(tx, tenantId, usuarioId, now);
}
