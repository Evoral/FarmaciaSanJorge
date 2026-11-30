/**
 * Pure login decision table. `LoginDecision` is internal only (used to choose what to write/audit);
 * `login.ts` collapses every rejection to the same generic message to prevent account enumeration.
 */

export type LoginDecision = "UNKNOWN_EMAIL" | "LOCKED" | "INACTIVE" | "WRONG_PASSWORD" | "OK";

export interface LoginDecisionInput {
  found: boolean;
  estado: string | null;
  bloqueadoHasta: Date | null;
  /** Always computed by the caller, even for `found: false`, to prevent timing enumeration. */
  passwordMatches: boolean;
  now: Date;
}

export function isLocked(bloqueadoHasta: Date | null, now: Date): boolean {
  return bloqueadoHasta !== null && bloqueadoHasta.getTime() > now.getTime();
}

/** Lockout is checked before password correctness so a locked account is rejected even with the right password. */
export function decideLogin(input: LoginDecisionInput): LoginDecision {
  if (!input.found) return "UNKNOWN_EMAIL";
  if (isLocked(input.bloqueadoHasta, input.now)) return "LOCKED";
  if (input.estado !== "ACTIVO") return "INACTIVE";
  if (!input.passwordMatches) return "WRONG_PASSWORD";
  return "OK";
}
