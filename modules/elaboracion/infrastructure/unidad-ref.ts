import type { TipoMagnitud, UnidadMedidaRef } from "../domain/calcular-ficha-tecnica";

export function unidadRef(u: { id: string; tipoMagnitud: string; factorABase: { toString(): string }; simbolo: string }): UnidadMedidaRef {
  return { id: u.id, tipoMagnitud: u.tipoMagnitud as TipoMagnitud, factorABase: u.factorABase.toString(), simbolo: u.simbolo };
}
