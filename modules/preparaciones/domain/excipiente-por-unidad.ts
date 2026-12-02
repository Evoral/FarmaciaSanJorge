/**
 * Excipiente per unidad or c.s.p. calculations (openspec/specs/excipiente-preparacion/spec.md):
 * subtracts drug weights when all components are weights; libro shows excipiente per dosis alongside active ingredients.
 */
import { type Decimal, dec } from "@/shared/decimal";
import type { UnidadDeConversion } from "@/shared/decimal/convertir-unidad";
import { formatNumero } from "@/shared/format/cantidad";
import { FORMAS_POR_UNIDAD } from "./etiqueta";
import { TEXTO_INSUMO_MAX } from "./insumo";

export interface ItemDosificable {
  formaFarmaceutica: string;
  cantidadUnidades: number;
  /** Decimal string in (0, 1]: how much of a dosis one unit holds. */
  fraccionDosisPorUnidad: string;
}

export function dosisDelItem(item: ItemDosificable): Decimal | null {
  if (!FORMAS_POR_UNIDAD.has(item.formaFarmaceutica) || item.cantidadUnidades <= 0) return null;
  return dec(item.fraccionDosisPorUnidad).times(item.cantidadUnidades);
}

const NOMBRE_UNIDAD: Record<string, readonly [string, string]> = {
  CAPSULA: ["cápsula", "cápsulas"],
  COMPRIMIDO: ["comprimido", "comprimidos"],
  OVULO: ["óvulo", "óvulos"],
  SUPOSITORIO: ["supositorio", "supositorios"],
};

export interface UnidadesDelItem {
  cantidad: Decimal;
  dosis: Decimal;
  singular: string;
  plural: string;
}

export function unidadesDelItem(item: ItemDosificable): UnidadesDelItem | null {
  const dosis = dosisDelItem(item);
  const nombre = NOMBRE_UNIDAD[item.formaFarmaceutica];
  if (!dosis || !dosis.greaterThan(0) || !nombre) return null;
  return { cantidad: dec(item.cantidadUnidades), dosis, singular: nombre[0], plural: nombre[1] };
}

export interface PesoFisico {
  cantidad: Decimal | string;
  unidad: UnidadDeConversion;
}

export interface LineaConPeso {
  cantidadAPesar: string | null;
  esEnraseManual: boolean;
  unidad: UnidadDeConversion;
  /** What the chosen lots weigh (a lot with corrected potencia or in U.I. weighs other than the active); absent without a lot plan. */
  pesoFisico?: PesoFisico | null;
}

function pesoDeLinea(linea: LineaConPeso): PesoFisico | null {
  if (linea.pesoFisico) return linea.pesoFisico;
  return linea.cantidadAPesar === null ? null : { cantidad: linea.cantidadAPesar, unidad: linea.unidad };
}

/** Total drug weight in MASA base unit; `null` if any line is not a fixed weight (volume, U.I. without lots, manual enrase) so nothing can be subtracted. */
export function pesoDeDrogas(lineas: readonly LineaConPeso[]): Decimal | null {
  let suma = dec(0);
  for (const linea of lineas) {
    const peso = linea.esEnraseManual ? null : pesoDeLinea(linea);
    if (!peso || peso.unidad.tipoMagnitud !== "MASA") return null;
    suma = suma.plus(dec(peso.cantidad).times(peso.unidad.factorABase));
  }
  return suma;
}

/** Physical weight per línea from its lot quantities (droga's unidad base); a línea without any is left to its active weight. */
export function conPesoFisico<L extends { id: string; unidadStock: UnidadDeConversion }>(
  lineas: readonly L[],
  cantidades: readonly { lineaPesajeId: string; cantidad: Decimal | string }[],
): (L & { pesoFisico: PesoFisico | null })[] {
  return lineas.map((linea) => {
    const deLinea = cantidades.filter((c) => c.lineaPesajeId === linea.id);
    const total = deLinea.reduce((suma, c) => suma.plus(c.cantidad), dec(0));
    return { ...linea, pesoFisico: deLinea.length > 0 ? { cantidad: total, unidad: linea.unidadStock } : null };
  });
}

export interface ExcipienteAPesar {
  total: Decimal;
  porUnidad: Decimal | null;
  porDosis: Decimal | null;
  drogas: Decimal | null;
}

export function cantidadExcipienteAPesar(input: {
  cantidad: Decimal | string;
  unidades: { cantidad: Decimal | string; dosis: Decimal | string } | null;
  pesoDrogas: Decimal | null;
  unidad: UnidadDeConversion;
}): ExcipienteAPesar {
  const drogas = input.pesoDrogas !== null && input.unidad.tipoMagnitud === "MASA" ? input.pesoDrogas.dividedBy(input.unidad.factorABase) : null;
  const cantidad = dec(input.cantidad);
  const cargado = input.unidades ? cantidad.times(input.unidades.cantidad) : cantidad;
  const total = drogas ? cargado.minus(drogas) : cargado;
  if (!input.unidades) return { total, porUnidad: null, porDosis: null, drogas };
  return {
    total,
    porUnidad: drogas ? total.dividedBy(input.unidades.cantidad).toDecimalPlaces(6) : cantidad,
    porDosis: total.dividedBy(input.unidades.dosis).toDecimalPlaces(6),
    drogas,
  };
}

/** Per dosis when typed per unidad (matches active ingredients per dosis in the libro), or drug name only for c.s.p. */
export function textoFormulaExcipiente(drogaNombre: string, unidadSimbolo: string, cantidadPorDosis: Decimal | string | null): string {
  const texto = cantidadPorDosis === null ? drogaNombre : `${drogaNombre} ${formatNumero(dec(cantidadPorDosis).toString())} ${unidadSimbolo}`;
  return texto.slice(0, TEXTO_INSUMO_MAX);
}

export function textoExcipientePorUnidad(cantidadPorUnidad: Decimal | string, unidadSimbolo: string, singular: string): string {
  return `= ${formatNumero(dec(cantidadPorUnidad).toString())} ${unidadSimbolo} por ${singular}`;
}

export function textoDesglosePorUnidad(cantidadPorUnidad: Decimal | string, unidadSimbolo: string, unidades: Decimal | string, plural: string): string {
  return `${formatNumero(dec(cantidadPorUnidad).toString())} ${unidadSimbolo} × ${formatNumero(dec(unidades).toString())} ${plural}`;
}

/** Notice shown when a U.I. (`ACTIVIDAD`) line has no lot plan yet, so its weight is unknown and not subtracted from the excipiente. */
export function avisoExcipienteUi(lineas: readonly { drogaNombre: string; unidad: { tipoMagnitud: string }; pesoFisico?: PesoFisico | null }[]): string | null {
  const ui = lineas.filter((l) => l.unidad.tipoMagnitud === "ACTIVIDAD" && !l.pesoFisico).map((l) => l.drogaNombre);
  if (ui.length === 0) return null;
  if (ui.length === 1) return `El peso de ${ui[0]} (U.I.) no está descontado del excipiente.`;
  return `El peso de ${ui.join(", ")} (U.I.) no está descontado del excipiente.`;
}
