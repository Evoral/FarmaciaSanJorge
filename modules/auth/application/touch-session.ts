/** Standalone idle-refresh: fails closed by re-reading and re-checking `checkSessionLifecycle` so an idle-expired or revoked session is never revived. */
import { withTenantTransaction } from "@/shared/db/transaction";
import { checkSessionLifecycle } from "../domain/session-policy";
import { findSesionById, touchSesion } from "../infrastructure/session-repository";

export async function touchSession(tenantId: string, sesionId: string, now: Date = new Date()): Promise<boolean> {
  return withTenantTransaction(tenantId, async (tx) => {
    const sesion = await findSesionById(tx, sesionId);
    if (sesion === null) return false;
    if (checkSessionLifecycle(sesion, now) !== null) return false;

    await touchSesion(tx, sesionId, now);
    return true;
  });
}
