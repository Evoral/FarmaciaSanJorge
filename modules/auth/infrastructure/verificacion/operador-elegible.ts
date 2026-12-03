/**
 * S7 eligibility filter for cuenta-de-sector operadores (openspec/specs/cuentas-de-sector/spec.md).
 * Shared by PIN and `credencial_operador` candidate queries so every method enforces the same gate.
 */
export const OPERADOR_ELEGIBLE = {
  estado: "ACTIVO",
  esSector: false,
  esTecnico: false,
  debeCambiarPassword: false,
} as const;
