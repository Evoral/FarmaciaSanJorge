/**
 * Internal diagnostic outcome for DT co-signature; every non-"OK" value must
 * collapse to one generic user message so it never leaks whether the DT
 * exists, is inactive, or has no current designation.
 */

export type CoFirmaDecision =
  | "DESCONOCIDO"
  | "BLOQUEADO"
  | "INACTIVO"
  | "DEBE_CAMBIAR_PASSWORD" // openspec/specs/contrasena-temporal/spec.md (CT8): never a password oracle nor a counted failure
  | "PASSWORD_INCORRECTA"
  | "NO_VIGENTE_DT"
  | "OK";

export interface CoFirmaDecisionInput {
  found: boolean;
  estado: string | null;
  bloqueadoHasta: Date | null;
  debeCambiarPassword: boolean;
  /** Always computed by caller even when `found` is `false` (constant-time discipline). */
  passwordMatches: boolean;
  esDtVigente: boolean;
  now: Date;
}

export function estaBloqueado(bloqueadoHasta: Date | null, now: Date): boolean {
  return bloqueadoHasta !== null && bloqueadoHasta.getTime() > now.getTime();
}

/**
 * Lockout and temporary-password checks precede password verification so a
 * temporary password is neither a password oracle nor a counted failure;
 * `NO_VIGENTE_DT` is checked last so it never leaks without a valid password.
 */
export function decideCoFirma(input: CoFirmaDecisionInput): CoFirmaDecision {
  if (!input.found) return "DESCONOCIDO";
  if (estaBloqueado(input.bloqueadoHasta, input.now)) return "BLOQUEADO";
  if (input.estado !== "ACTIVO") return "INACTIVO";
  if (input.debeCambiarPassword) return "DEBE_CAMBIAR_PASSWORD";
  if (!input.passwordMatches) return "PASSWORD_INCORRECTA";
  if (!input.esDtVigente) return "NO_VIGENTE_DT";
  return "OK";
}
