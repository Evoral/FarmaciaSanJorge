/**
 * `comprobante_compra` stores puntoVenta and numero without leading zeros,
 * so they are stripped here to match.
 */
export interface BusquedaFactura {
  puntoVenta?: string;
  numero: string;
}

function sinCerosIzquierda(digitos: string): string {
  return digitos.replace(/^0+(?=\d)/, "");
}

export function parseBusquedaFactura(texto: string): BusquedaFactura | null {
  const grupos = texto.match(/\d+/g);
  if (!grupos) return null;
  if (grupos.length === 1) return { numero: sinCerosIzquierda(grupos[0]) };
  return { puntoVenta: sinCerosIzquierda(grupos[0]), numero: sinCerosIzquierda(grupos[grupos.length - 1]) };
}
