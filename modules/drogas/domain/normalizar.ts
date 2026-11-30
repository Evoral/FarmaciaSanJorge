/**
 * Exact text normalization for droga names/synonyms (openspec/specs/sinonimos-droga/spec.md) and PDF matching
 * (openspec/specs/importacion-receta-pdf/spec.md): lowercase, NFD without diacritics, collapsed whitespace. No fuzzy
 * matching so misspellings never match; DB twin `fsj.normalizar_nombre(text)` also folds ligatures (ß, æ), so DB
 * comparisons normalize both sides with SQL.
 */

export function normalizarTexto(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function coincideNormalizado(a: string, b: string): boolean {
  return normalizarTexto(a) === normalizarTexto(b);
}
