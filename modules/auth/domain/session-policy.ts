import { AUTH_POLICY } from "@/shared/auth/policy";

/** `expira_en` is fixed at creation time and never extended on idle refresh. */
export function computeAbsoluteExpiry(creadaEn: Date): Date {
  return new Date(creadaEn.getTime() + AUTH_POLICY.sessionAbsoluteHours * 60 * 60 * 1000);
}

export function isAbsoluteExpired(expiraEn: Date, now: Date): boolean {
  return now.getTime() >= expiraEn.getTime();
}

/** Shared sector sessions get the longer idle timeout (openspec/specs/cuentas-de-sector/spec.md, S13). */
export function idleMinutesFor(esSector: boolean): number {
  return esSector ? AUTH_POLICY.sessionIdleMinutesSector : AUTH_POLICY.sessionIdleMinutes;
}

export function isIdleExpired(ultimoUsoEn: Date, now: Date, esSector = false): boolean {
  return now.getTime() - ultimoUsoEn.getTime() > idleMinutesFor(esSector) * 60 * 1000;
}

export interface SessionLifecycleRow {
  expiraEn: Date;
  ultimoUsoEn: Date;
  revocadaEn: Date | null;
}

export type SessionInvalidReason = "REVOKED" | "ABSOLUTE_EXPIRED" | "IDLE_EXPIRED";

/** Checks revocation first (invalid regardless of timing), then absolute expiry, then idle expiry; callers collapse all non-null reasons into a generic error. */
export function checkSessionLifecycle(session: SessionLifecycleRow, now: Date, esSector = false): SessionInvalidReason | null {
  if (session.revocadaEn !== null) return "REVOKED";
  if (isAbsoluteExpired(session.expiraEn, now)) return "ABSOLUTE_EXPIRED";
  if (isIdleExpired(session.ultimoUsoEn, now, esSector)) return "IDLE_EXPIRED";
  return null;
}
