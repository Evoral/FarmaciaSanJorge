/**
 * Droga synonyms (openspec/specs/sinonimos-droga/spec.md): within a tenant's vigente rows, a normalized name is either
 * one droga's name or one synonym — never both, never twice (enforced by DB unique indexes and INV-DRG-002 triggers).
 */

export type ConflictoNombreDroga =
  | { tipo: "droga"; drogaId: string; drogaNombre: string }
  | { tipo: "sinonimo"; drogaId: string; drogaNombre: string; sinonimo: string };

/** Uses "de esta droga" when `drogaPropiaId` matches the conflicting droga. */
export function mensajeConflictoNombre(conflicto: ConflictoNombreDroga, drogaPropiaId?: string): string {
  if (conflicto.tipo === "droga") {
    return conflicto.drogaId === drogaPropiaId ? `«${conflicto.drogaNombre}» ya es el nombre de esta droga.` : `«${conflicto.drogaNombre}» ya es el nombre de otra droga.`;
  }
  return conflicto.drogaId === drogaPropiaId
    ? `«${conflicto.sinonimo}» ya es otro nombre de esta droga. Quitalo de «Otros nombres» si querés usarlo como nombre principal.`
    : `«${conflicto.sinonimo}» ya es otro nombre de ${conflicto.drogaNombre}.`;
}

/** Display-only form: trimmed, inner whitespace collapsed, case and accents kept. */
export function limpiarSinonimo(texto: string): string {
  return texto.replace(/\s+/g, " ").trim();
}

export const SINONIMO_MAX_LARGO = 200;
