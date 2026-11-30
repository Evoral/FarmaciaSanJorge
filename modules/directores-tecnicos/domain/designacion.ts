/**
 * Pure domain rules for Director Técnico designations; DB triggers/constraints remain authoritative for `INV-DT-*`.
 */
export const CARACTERES_DESIGNACION = ["TITULAR", "SUPLENTE"] as const;
export type CaracterDesignacion = (typeof CARACTERES_DESIGNACION)[number];

export const CARACTER_LABELS: Record<CaracterDesignacion, string> = {
  TITULAR: "Titular",
  SUPLENTE: "Suplente",
};

/** UX pre-check mirroring DB constraint `designacion_dt_vigencia_check` (`vigenteHasta >= vigenteDesde`). */
export function validarRangoVigencia(vigenteDesde: string, vigenteHasta: string | null): string | null {
  if (vigenteHasta !== null && vigenteHasta < vigenteDesde) {
    return "La fecha de cese no puede ser anterior a la fecha de designación.";
  }
  return null;
}
