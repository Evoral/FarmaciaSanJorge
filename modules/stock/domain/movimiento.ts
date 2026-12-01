import { dec } from "@/shared/decimal";

// Must match fsj.movimiento_stock_aplicar(): every other tipo subtracts, AJUSTE included (DP-21b).
export const TIPOS_MOVIMIENTO_QUE_SUMAN = ["INGRESO_COMPRA", "INGRESO_INICIAL", "INGRESO_ELABORACION", "CORRECCION_INICIAL_SUMA"] as const;

export function signoMovimiento(tipo: string): 1 | -1 {
  return (TIPOS_MOVIMIENTO_QUE_SUMAN as readonly string[]).includes(tipo) ? 1 : -1;
}

export function cantidadConSigno(tipo: string, cantidad: string): string {
  return dec(cantidad).times(signoMovimiento(tipo)).toString();
}
