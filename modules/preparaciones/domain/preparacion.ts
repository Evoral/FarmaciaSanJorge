/**
 * Pure domain rules for preparación confirmation: INV-S15 (pharmacist can override partida selection;
 * amounts remain system-computed), INV-S18 (opening a lot unnecessarily requires motivo), and manual-enrase validation.
 */
import { Decimal } from "@/shared/decimal";
import { ValidationError } from "@/shared/errors";

export function validarCantidadManual(cantidad: Decimal, lineaOrden: number): void {
  if (!cantidad.isFinite() || cantidad.lessThanOrEqualTo(0)) {
    throw new ValidationError(
      `La línea ${lineaOrden + 1} es de enrase manual: la cantidad real registrada debe ser mayor que 0.`,
    );
  }
}

/** True when `elegidas` differs from `propuestas` (order-independent); amounts are recomputed either way. */
export function esDesvioPropuesta(propuestas: readonly string[], elegidas: readonly string[]): boolean {
  if (propuestas.length !== elegidas.length) return true;
  const propuestasSet = new Set(propuestas);
  return elegidas.some((id) => !propuestasSet.has(id));
}

export { requiereMotivoAperturaAdicional, type PartidaConEstadoApertura } from "./apertura-adicional";

export function formatearMedicoTexto(nombre: string, apellido: string, matricula: string): string {
  return `${apellido}, ${nombre} — matrícula ${matricula}`;
}

export function formatearPacienteTexto(nombre: string, apellido: string): string {
  return `${apellido}, ${nombre}`;
}

export interface LineaFormulaTexto {
  drogaNombre: string;
  cantidad: string;
  unidadSimbolo: string;
  esEnraseManual: boolean;
}

export function formatearFormulaTexto(lineas: readonly LineaFormulaTexto[]): string {
  return lineas
    .map((l) => `${l.drogaNombre}: ${l.cantidad} ${l.unidadSimbolo}${l.esEnraseManual ? " (enrase manual)" : ""}`)
    .join("; ");
}
