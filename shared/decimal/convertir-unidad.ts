/**
 * Pure quantity conversion between `fsj.unidad_medida` rows of the same
 * `tipo_magnitud` (`valor * factor_origen / factor_destino`, matching DB `fsj.convertir`).
 * Never converts across magnitudes: callers must check `mismaMagnitud` first.
 */
import { Decimal, dec } from "./index";

export interface UnidadDeConversion {
  factorABase: Decimal | string;
  tipoMagnitud: string;
}

export function mismaMagnitud(a: UnidadDeConversion, b: UnidadDeConversion): boolean {
  return a.tipoMagnitud === b.tipoMagnitud;
}

/** Converts `valor` from `origen` to `destino`; throws `RangeError` across magnitudes. */
export function convertirCantidad(valor: Decimal | string, origen: UnidadDeConversion, destino: UnidadDeConversion): Decimal {
  if (!mismaMagnitud(origen, destino)) {
    throw new RangeError(`convertirCantidad: cannot convert ${origen.tipoMagnitud} into ${destino.tipoMagnitud} (INV-M01).`);
  }
  const factorOrigen = dec(origen.factorABase);
  const factorDestino = dec(destino.factorABase);
  if (factorOrigen.equals(factorDestino)) return dec(valor);
  return dec(valor).times(factorOrigen).dividedBy(factorDestino);
}
