import { formatCantidadesFila, type CantidadFormateada, type CatalogoUnidades } from "@/shared/format/cantidad";
import { cantidadConSigno, signoMovimiento } from "../domain/movimiento";

interface MovimientoConSaldo {
  tipo: string;
  cantidad: string;
  saldoLote: string;
  unidadId: string;
  unidadSimbolo: string;
}

/** The signed quantity and the lote balance of a kardex row, both in the same unit. */
export function formatCantidadYSaldo(mov: MovimientoConSaldo, catalogo: CatalogoUnidades): { cantidad: CantidadFormateada; saldo: CantidadFormateada } {
  const [cantidad, saldo] = formatCantidadesFila([cantidadConSigno(mov.tipo, mov.cantidad), mov.saldoLote], { id: mov.unidadId, simbolo: mov.unidadSimbolo }, catalogo);
  const conMas = signoMovimiento(mov.tipo) > 0 ? { texto: `+${cantidad!.texto}`, exacto: `+${cantidad!.exacto}` } : cantidad!;
  return { cantidad: conMas, saldo: saldo! };
}
