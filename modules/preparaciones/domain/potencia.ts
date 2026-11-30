/**
 * Purity / activity correction per partida (PORCENTAJE: physical = active * 100 / potencia;
 * ACTIVIDAD: physical = active UI / uiPorGramo). Stock is always decremented in physical units.
 * Corrected physical weights round UP to `DECIMALES_PESO_FISICO` (never under-dosing), capped at balance;
 * 100% lots are unrounded to match `proponerReparto`.
 */
import { Decimal, dec } from "@/shared/decimal";
import { convertirCantidad, type UnidadDeConversion } from "@/shared/decimal/convertir-unidad";
import { ordenarParaConsumo, type PartidaDisponible } from "@/modules/stock/domain/reparto";

export const POTENCIA_SIN_CORRECCION = "100";

/** INV-S12 in the DB (`v_tolerancia` = 10^-4) is sized for this value: change both together. */
export const DECIMALES_PESO_FISICO = 4;

const UNIDAD_GRAMO: UnidadDeConversion = { factorABase: "1", tipoMagnitud: "MASA" };

export type FactorPotencia =
  | { readonly tipo: "PORCENTAJE"; readonly valor: Decimal | string }
  | { readonly tipo: "ACTIVIDAD"; readonly uiPorGramo: Decimal | string };

export type FactorPotenciaInput = FactorPotencia | Decimal | string | null | undefined;

function esFactorTaggeado(input: FactorPotenciaInput): input is FactorPotencia {
  return typeof input === "object" && input !== null && "tipo" in input;
}

function normalizarFactor(input: FactorPotenciaInput): FactorPotencia {
  if (esFactorTaggeado(input)) {
    if (input.tipo === "ACTIVIDAD") {
      if (!dec(input.uiPorGramo).greaterThan(0)) {
        throw new RangeError("potencia: uiPorGramo must be greater than zero.");
      }
      return input;
    }
    return input;
  }
  return { tipo: "PORCENTAJE", valor: potenciaEfectiva(input) };
}

export function factorDePartida(partida: {
  potenciaDeclarada?: Decimal | string | null;
  actividadDeclarada?: Decimal | string | null;
}): FactorPotencia {
  if (partida.actividadDeclarada !== null && partida.actividadDeclarada !== undefined) {
    return { tipo: "ACTIVIDAD", uiPorGramo: partida.actividadDeclarada };
  }
  return { tipo: "PORCENTAJE", valor: potenciaEfectiva(partida.potenciaDeclarada) };
}

export function potenciaEfectiva(potencia: Decimal | string | null | undefined): Decimal {
  return potencia === null || potencia === undefined ? dec(POTENCIA_SIN_CORRECCION) : dec(potencia);
}

export function tieneCorreccion(factor: FactorPotenciaInput): boolean {
  const f = normalizarFactor(factor);
  if (f.tipo === "ACTIVIDAD") return true;
  return !dec(f.valor).equals(POTENCIA_SIN_CORRECCION);
}

export function activoDesdeFisico(
  fisico: Decimal | string,
  factor: FactorPotenciaInput,
  unidadStock: UnidadDeConversion = UNIDAD_GRAMO,
): Decimal {
  const f = normalizarFactor(factor);
  if (f.tipo === "ACTIVIDAD") {
    const fisicoEnGramos = convertirCantidad(fisico, unidadStock, UNIDAD_GRAMO);
    return fisicoEnGramos.times(dec(f.uiPorGramo));
  }
  const p = dec(f.valor);
  return p.equals(POTENCIA_SIN_CORRECCION) ? dec(fisico) : dec(fisico).times(p).dividedBy(100);
}

/** Physical weight (in `unidadStock`, default GRAMO for ACTIVIDAD) containing `activo`, rounded up to avoid under-dosing. */
export function fisicoParaActivo(
  activo: Decimal | string,
  factor: FactorPotenciaInput,
  unidadStock: UnidadDeConversion = UNIDAD_GRAMO,
): Decimal {
  const f = normalizarFactor(factor);
  if (f.tipo === "ACTIVIDAD") {
    const gramos = dec(activo).dividedBy(dec(f.uiPorGramo));
    const enUnidadStock = convertirCantidad(gramos, UNIDAD_GRAMO, unidadStock);
    return enUnidadStock.toDecimalPlaces(DECIMALES_PESO_FISICO, Decimal.ROUND_UP);
  }
  const p = dec(f.valor);
  if (p.equals(POTENCIA_SIN_CORRECCION)) return dec(activo);
  return dec(activo).times(100).dividedBy(p).toDecimalPlaces(DECIMALES_PESO_FISICO, Decimal.ROUND_UP);
}

export interface PartidaConPotencia extends PartidaDisponible {
  potenciaDeclarada: string | null;
  actividadDeclarada?: string | null;
}

export interface RepartoActivoLinea {
  partidaId: string;
  cantidad: Decimal;
  activo: Decimal;
  /** Percent (100 if undeclared), or `null` for ACTIVIDAD lots. */
  potenciaAplicada: Decimal | null;
  /** U.I./g for ACTIVIDAD lots. */
  actividadAplicada: Decimal | null;
}

export type RepartoActivoResultado =
  | { ok: true; lineas: readonly RepartoActivoLinea[]; totalFisico: Decimal }
  | { ok: false; motivo: "STOCK_INSUFICIENTE"; /** In active terms (same unit as the línea's cantidadAPesar). */ faltante: Decimal };

/** Splits `activoRequerido` in active terms across `partidas` (abiertas first, then FEFO). */
export function proponerRepartoActivo(
  partidas: readonly PartidaConPotencia[],
  activoRequerido: Decimal | string,
  jornadaActual: string,
  unidadStock: UnidadDeConversion = UNIDAD_GRAMO,
): RepartoActivoResultado {
  const requerido = dec(activoRequerido);
  if (!requerido.greaterThan(0)) {
    throw new RangeError("proponerRepartoActivo: activoRequerido must be greater than zero.");
  }

  const lineas: RepartoActivoLinea[] = [];
  let restante = requerido;
  let totalFisico = dec(0);

  for (const partida of ordenarParaConsumo(partidas, jornadaActual)) {
    if (!restante.greaterThan(0)) break;
    const factor = factorDePartida(partida);
    const disponible = dec(partida.cantidadDisponible);
    const activoDisponible = activoDesdeFisico(disponible, factor, unidadStock);

    let cantidad: Decimal;
    let activo: Decimal;
    if (activoDisponible.greaterThan(restante)) {
      cantidad = Decimal.min(fisicoParaActivo(restante, factor, unidadStock), disponible);
      activo = restante;
    } else {
      cantidad = disponible;
      activo = activoDisponible;
    }

    lineas.push({
      partidaId: partida.id,
      cantidad,
      activo,
      potenciaAplicada: factor.tipo === "PORCENTAJE" ? dec(factor.valor) : null,
      actividadAplicada: factor.tipo === "ACTIVIDAD" ? dec(factor.uiPorGramo) : null,
    });
    totalFisico = totalFisico.plus(cantidad);
    restante = restante.minus(activo);
  }

  if (restante.greaterThan(0)) {
    return { ok: false, motivo: "STOCK_INSUFICIENTE", faltante: restante };
  }
  return { ok: true, lineas, totalFisico };
}
