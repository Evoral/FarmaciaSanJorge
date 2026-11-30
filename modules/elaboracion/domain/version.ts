import { DomainError } from "@/shared/errors";

/** `maxVersionActual` is 0 when no ficha exists yet; DB enforces `version > 0`. */
export function siguienteVersionFicha(maxVersionActual: number): number {
  if (!Number.isInteger(maxVersionActual) || maxVersionActual < 0) {
    throw new DomainError(`Número de versión inválido: ${maxVersionActual}.`);
  }
  return maxVersionActual + 1;
}
