/**
 * Creates a session row for an already-authenticated usuario; `tenantId`/`usuarioId` must come from the verified record, never request input.
 * Cookie writing is left to the Server Action so other writes can finish first.
 */
import { generateOpaqueToken, hashToken } from "../domain/token";
import { computeAbsoluteExpiry } from "../domain/session-policy";
import { insertSesion } from "../infrastructure/session-repository";

export interface CreateSessionResult {
  rawToken: string;
  sesionId: string;
  creadaEn: Date;
  expiraEn: Date;
}

export async function createSession(
  usuarioId: string,
  tenantId: string,
  ip: string | null,
  userAgent: string | null,
): Promise<CreateSessionResult> {
  const rawToken = generateOpaqueToken();
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expiraEn = computeAbsoluteExpiry(now);

  const sesion = await insertSesion({ tenantId, usuarioId, tokenHash, ip, userAgent, expiraEn });

  return { rawToken, sesionId: sesion.id, creadaEn: sesion.creadaEn, expiraEn: sesion.expiraEn };
}
