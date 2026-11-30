/**
 * Pure decision table for whether a usuario may act as operador of a cuenta de sector (openspec/specs/cuentas-de-sector/spec.md).
 * Internal only -- never returned to callers as-is.
 */

export type CandidatoOperadorDecision = "NO_ENCONTRADO" | "INACTIVO" | "NO_ES_EMPLEADO" | "DEBE_CAMBIAR_PASSWORD" | "OK";

export interface CandidatoOperadorInput {
  encontrado: boolean;
  estado: string | null;
  /** A cuenta de sector identifies nobody: it can never be the operador. */
  esSector: boolean;
  esTecnico: boolean;
  /** Temporary-password users cannot identify themselves in a shared session until they change it (openspec/specs/contrasena-temporal/spec.md). */
  debeCambiarPassword: boolean;
}

export function decideCandidatoOperador(input: CandidatoOperadorInput): CandidatoOperadorDecision {
  if (!input.encontrado) return "NO_ENCONTRADO";
  if (input.esSector || input.esTecnico) return "NO_ES_EMPLEADO";
  if (input.estado !== "ACTIVO") return "INACTIVO";
  if (input.debeCambiarPassword) return "DEBE_CAMBIAR_PASSWORD";
  return "OK";
}
