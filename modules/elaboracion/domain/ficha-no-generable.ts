/**
 * Stable error code + Spanish message when a ficha técnica cannot be calculated
 * (`openspec/specs/presupuesto-receta/spec.md`), plus line-equality comparison for vigencia.
 */
import { DomainError } from "@/shared/errors";
import { dec } from "@/shared/decimal";
import type { LineaPesajeCalculada } from "./calcular-ficha-tecnica";

/** Validation codes from `openspec/specs/ficha-tecnica/spec.md` plus configuration/data errors. */
export type CodigoFichaNoGenerable = "V1" | "V2" | "V4" | "V5" | "V6" | "V7" | "V8" | "V9" | "V10" | "V11" | "SIN_UNIDAD_BASE" | "DATOS_INVALIDOS";

export const CODIGOS_FICHA_NO_GENERABLE: readonly CodigoFichaNoGenerable[] = [
  "V1",
  "V2",
  "V4",
  "V5",
  "V6",
  "V7",
  "V8",
  "V9",
  "V10",
  "V11",
  "SIN_UNIDAD_BASE",
  "DATOS_INVALIDOS",
];

export function esCodigoFichaNoGenerable(codigo: string): codigo is CodigoFichaNoGenerable {
  return (CODIGOS_FICHA_NO_GENERABLE as readonly string[]).includes(codigo);
}

export class FichaNoGenerableError extends DomainError {
  readonly codigo: CodigoFichaNoGenerable;

  constructor(codigo: CodigoFichaNoGenerable, message: string) {
    super(message);
    this.codigo = codigo;
  }
}

export interface LineaPesajeGuardada {
  drogaId: string;
  cantidadTeorica: string | null;
  excesoAplicado: string;
  cantidadAPesar: string | null;
  unidadMedidaId: string;
  esEnraseManual: boolean;
  /** Null for non-concentration lines (and legacy rows). */
  prescripcion?: string | null;
}

/** A decimal in canonical form ("3.000" and "3" agree), or "-" for `null`. */
function decimalCanonico(valor: { toString(): string } | null): string {
  return valor === null ? "-" : dec(valor.toString()).toString();
}

function claveLinea(
  drogaId: string,
  unidadMedidaId: string,
  esEnraseManual: boolean,
  prescripcion: string | null | undefined,
  cantidades: readonly ({ toString(): string } | null)[],
): string {
  return [drogaId, unidadMedidaId, String(esEnraseManual), prescripcion ?? "-", ...cantidades.map(decimalCanonico)].join("|");
}

/**
 * Compares calculated vs stored lines by drug, unit, manual flag, prescription, and canonical quantities.
 * Line position is ignored because legacy fichas may have been saved before load-order tracking.
 */
export function mismasLineasPesaje(calculadas: readonly LineaPesajeCalculada[], guardadas: readonly LineaPesajeGuardada[]): boolean {
  if (calculadas.length !== guardadas.length) return false;
  const nuevas = calculadas.map((c) => claveLinea(c.drogaId, c.unidadMedida.id, c.esEnraseManual, c.prescripcion, [c.cantidadTeorica, c.excesoAplicado, c.cantidadAPesar])).sort();
  const actuales = guardadas.map((g) => claveLinea(g.drogaId, g.unidadMedidaId, g.esEnraseManual, g.prescripcion, [g.cantidadTeorica, g.excesoAplicado, g.cantidadAPesar])).sort();
  return nuevas.every((clave, i) => clave === actuales[i]);
}
