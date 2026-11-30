/**
 * Pure display-only formatting for stock quantities (es-AR, `decimal.js`).
 * Never feeds stored values or form inputs; conversion factors come from
 * the unit catalog, never hardcoded constants. Zero is shown in base unit;
 * non-zero values rounding to zero show `< 0,01 <unidad>`.
 */
import { Decimal } from "@/shared/decimal";

export interface UnidadFormato {
  id: string;
  codigo: string;
  simbolo: string;
  tipoMagnitud: string;
  factorABase: string;
  esBase: boolean;
  /** `false` for a unit dada de baja (still formats historical quantities); omitted = vigente. */
  vigente?: boolean;
}

export interface UnidadOrigen {
  id: string;
  simbolo: string;
}

export type ModoCantidad = "auto" | "base";

export interface CantidadFormateada {
  texto: string;
  /** Unrounded value in the original unit, for `title` tooltips. */
  exacto: string;
}

/** Only whitelisted unit `codigo` chains are converted; all others keep their own unit. */
export const CADENAS_CONVERTIBLES: Readonly<Record<string, readonly string[]>> = {
  MASA: ["MICROGRAMO", "MILIGRAMO", "GRAMO", "KILOGRAMO"],
  VOLUMEN: ["MICROLITRO", "MILILITRO", "LITRO"],
};

/** Subset of `CADENAS_CONVERTIBLES` that pharmacists actually measure with (omits mcg/mcL). */
export const UNIDADES_PRACTICAS: Readonly<Record<string, readonly string[]>> = {
  MASA: ["MILIGRAMO", "GRAMO", "KILOGRAMO"],
  VOLUMEN: ["MILILITRO", "LITRO"],
};

const DECIMALES_AUTO = 2;
const DECIMALES_BASE = 3;
const LIMITE_ENTERO = new Decimal(10000); // at most 4 integer digits

interface UnidadConvertible {
  unidad: UnidadFormato;
  factor: Decimal;
}

export interface CatalogoUnidades {
  readonly porId: ReadonlyMap<string, UnidadFormato>;
  /** `tipoMagnitud` -> whitelisted units, largest factor first. */
  readonly cadenas: ReadonlyMap<string, readonly UnidadConvertible[]>;
}

function esConvertible(unidad: UnidadFormato): boolean {
  return CADENAS_CONVERTIBLES[unidad.tipoMagnitud]?.includes(unidad.codigo) ?? false;
}

export function crearCatalogoUnidades(unidades: readonly UnidadFormato[]): CatalogoUnidades {
  const porId = new Map<string, UnidadFormato>();
  const cadenas = new Map<string, UnidadConvertible[]>();
  for (const unidad of unidades) {
    porId.set(unidad.id, unidad);
    if (!esConvertible(unidad)) continue;
    const cadena = cadenas.get(unidad.tipoMagnitud) ?? [];
    cadena.push({ unidad, factor: new Decimal(unidad.factorABase) });
    cadenas.set(unidad.tipoMagnitud, cadena);
  }
  for (const cadena of cadenas.values()) cadena.sort((a, b) => b.factor.comparedTo(a.factor));
  return { porId, cadenas };
}

/** es-AR number with trailing zeros stripped; rounds (`ROUND_HALF_UP`) only when `maxDecimales` is given. */
export function formatNumero(valor: Decimal | string, maxDecimales?: number): string {
  const numero = typeof valor === "string" ? new Decimal(valor) : valor;
  const redondeado = maxDecimales === undefined ? numero : numero.toDecimalPlaces(maxDecimales);
  const [entero = "0", fraccion = ""] = redondeado.abs().toFixed().split(".");
  const decimales = fraccion.replace(/0+$/, "");
  const signo = redondeado.isNegative() && !redondeado.isZero() ? "-" : "";
  return `${signo}${entero.replace(/\B(?=(\d{3})+(?!\d))/g, ".")}${decimales ? `,${decimales}` : ""}`;
}

/** Exact value in its recorded unit (trailing zeros stripped) for legal records. */
export function formatCantidadExacta(valor: string, simbolo: string): string {
  const numero = parse(valor);
  return numero === null ? `${valor} ${simbolo}`.trim() : `${formatNumero(numero)} ${simbolo}`.trim();
}

const GRAMOS_POR_SIMBOLO: Readonly<Record<string, string>> = { mcg: "0.000001", mg: "0.001", g: "1", kg: "1000" };

/** Exact mass equivalence in g/mg excluding the current unit; `null` for non-mass units. */
export function equivalenciaGramosMg(valor: string, simbolo: string): string | null {
  const gramosPorUnidad = GRAMOS_POR_SIMBOLO[simbolo];
  const numero = parse(valor);
  if (gramosPorUnidad === undefined || numero === null) return null;
  const gramos = numero.times(gramosPorUnidad);
  const partes: string[] = [];
  if (simbolo !== "g") partes.push(`${formatNumero(gramos)} g`);
  if (simbolo !== "mg") partes.push(`${formatNumero(gramos.times(1000))} mg`);
  return partes.join(" · ");
}

export interface CantidadesFichaTecnica {
  principal: string;
  simboloPrincipal: string;
  equivalencia: string | null;
}

/** Ficha técnica display: mass shown primarily in mg with gram equivalence; `null` for non-mass. */
export function cantidadesFichaTecnica(valor: string, simbolo: string): CantidadesFichaTecnica | null {
  const gramosPorUnidad = GRAMOS_POR_SIMBOLO[simbolo];
  const numero = parse(valor);
  if (gramosPorUnidad === undefined || numero === null) return null;
  const gramos = numero.times(gramosPorUnidad);
  const mg = gramos.times(1000);
  return {
    principal: formatNumero(mg),
    simboloPrincipal: "mg",
    equivalencia: `= ${formatNumero(gramos)} g`,
  };
}

const CADENAS_POR_SIMBOLO: readonly (readonly { simbolo: string; factor: string }[])[] = [
  [
    { simbolo: "kg", factor: "1000" },
    { simbolo: "g", factor: "1" },
    { simbolo: "mg", factor: "0.001" },
    { simbolo: "mcg", factor: "0.000001" },
  ],
  [
    { simbolo: "L", factor: "1000" },
    { simbolo: "mL", factor: "1" },
    { simbolo: "mcL", factor: "0.001" },
  ],
];

/** Whole-number stock summary choosing the largest practical unit >= 1 before rounding. */
export function formatStockEntero(valor: string, simbolo: string): string {
  const numero = parse(valor);
  if (numero === null) return `${valor} ${simbolo}`.trim();
  const cadena = CADENAS_POR_SIMBOLO.find((c) => c.some((u) => u.simbolo === simbolo));
  if (!cadena) return `${formatNumero(numero, 0)} ${simbolo}`.trim();
  // mcg / mcL are never the display unit: nobody weighs or measures stock in them.
  const practicas = cadena.filter((u) => !u.simbolo.startsWith("mc"));
  const valorBase = numero.times(cadena.find((u) => u.simbolo === simbolo)!.factor);
  if (valorBase.isZero()) return `0 ${practicas.find((u) => u.factor === "1")!.simbolo}`;
  for (const unidad of practicas) {
    const enUnidad = valorBase.div(unidad.factor);
    if (enUnidad.abs().greaterThanOrEqualTo(1)) return `${formatNumero(enUnidad.toDecimalPlaces(0))} ${unidad.simbolo}`;
  }
  return `< 1 ${practicas[practicas.length - 1]!.simbolo}`;
}

/** Formats one quantity; `opciones.en` forces the display unit if in the same convertible chain. */
export function formatCantidad(
  valor: string,
  unidad: UnidadOrigen,
  catalogo: CatalogoUnidades,
  opciones: { modo?: ModoCantidad; en?: UnidadFormato | null } = {},
): CantidadFormateada {
  const numero = parse(valor);
  if (numero === null) return { texto: `${valor} ${unidad.simbolo}`.trim(), exacto: `${valor} ${unidad.simbolo}`.trim() };
  const exacto = `${formatNumero(numero)} ${unidad.simbolo}`.trim();

  const modo = opciones.modo ?? "auto";
  const conversion = contexto(unidad, catalogo);
  if (!conversion) return { texto: redondear(numero, DECIMALES_AUTO, unidad.simbolo), exacto };

  const valorBase = numero.times(conversion.factorOrigen);
  const destino =
    opciones.en && conversion.cadena.some((c) => c.unidad.id === opciones.en!.id)
      ? conversion.cadena.find((c) => c.unidad.id === opciones.en!.id)!
      : modo === "base" || numero.isZero()
        ? conversion.base
        : elegirEnCadena(valorBase.abs(), conversion.cadena);

  const decimales = modo === "base" ? DECIMALES_BASE : DECIMALES_AUTO;
  return { texto: redondear(valorBase.div(destino.factor), decimales, destino.unidad.simbolo), exacto };
}

/** Formats multiple quantities of one row in a single unit (chosen from the largest absolute value) for comparison. */
export function formatCantidadesFila(
  valores: readonly string[],
  unidad: UnidadOrigen,
  catalogo: CatalogoUnidades,
  modo: ModoCantidad = "auto",
): CantidadFormateada[] {
  const conversion = contexto(unidad, catalogo);
  let en: UnidadFormato | null = null;
  if (conversion && modo === "auto") {
    const numeros = valores.map(parse).filter((n): n is Decimal => n !== null);
    const mayor = numeros.reduce((max, n) => (n.abs().greaterThan(max) ? n.abs() : max), new Decimal(0));
    en = mayor.isZero() ? conversion.base.unidad : elegirEnCadena(mayor.times(conversion.factorOrigen), conversion.cadena).unidad;
  }
  return valores.map((valor) => formatCantidad(valor, unidad, catalogo, { modo, en }));
}

export interface EquivalenciaPractica {
  unidadId: string;
  texto: string;
}

export interface EquivalenciasPracticas {
  primaria: EquivalenciaPractica;
  secundaria: EquivalenciaPractica | null;
}

/** Vigente `UNIDADES_PRACTICAS` of `unidad`'s magnitude, smallest first; empty if non-convertible. */
export function unidadesPracticas(unidad: UnidadOrigen, catalogo: CatalogoUnidades): UnidadFormato[] {
  return practicasDe(unidad, catalogo)?.practicas.map((c) => c.unidad) ?? [];
}

/** Two exact practical-unit equivalences without rounding (falls back to `unidad` if none). */
export function equivalenciasPracticas(valor: string, unidad: UnidadOrigen, catalogo: CatalogoUnidades): EquivalenciasPracticas {
  const numero = parse(valor);
  const contextoPractico = numero === null ? null : practicasDe(unidad, catalogo);
  if (numero === null || !contextoPractico) {
    return { primaria: { unidadId: unidad.id, texto: formatCantidadExacta(valor, unidad.simbolo) }, secundaria: null };
  }

  const { practicas, factorOrigen } = contextoPractico;
  const valorBase = numero.times(factorOrigen);
  let indicePrimaria = 0;
  for (let i = practicas.length - 1; i >= 0; i--) {
    if (valorBase.abs().div(practicas[i]!.factor).greaterThanOrEqualTo(1)) {
      indicePrimaria = i;
      break;
    }
  }
  const indiceSecundaria = indicePrimaria > 0 ? indicePrimaria - 1 : practicas.length > 1 ? 1 : null;

  const equivalencia = (c: UnidadConvertible): EquivalenciaPractica => ({
    unidadId: c.unidad.id,
    texto: `${formatNumero(valorBase.div(c.factor))} ${c.unidad.simbolo}`.trim(),
  });
  return {
    primaria: equivalencia(practicas[indicePrimaria]!),
    secundaria: indiceSecundaria === null ? null : equivalencia(practicas[indiceSecundaria]!),
  };
}

function practicasDe(
  unidad: UnidadOrigen,
  catalogo: CatalogoUnidades,
): { factorOrigen: Decimal; practicas: readonly UnidadConvertible[] } | null {
  const conversion = contexto(unidad, catalogo);
  if (!conversion) return null;
  const codigos = UNIDADES_PRACTICAS[conversion.base.unidad.tipoMagnitud] ?? [];
  const practicas = conversion.cadena.filter((c) => codigos.includes(c.unidad.codigo) && c.unidad.vigente !== false).reverse();
  return practicas.length === 0 ? null : { factorOrigen: conversion.factorOrigen, practicas };
}

function parse(valor: string): Decimal | null {
  try {
    return new Decimal(valor.trim());
  } catch {
    return null;
  }
}

function contexto(
  unidad: UnidadOrigen,
  catalogo: CatalogoUnidades,
): { factorOrigen: Decimal; cadena: readonly UnidadConvertible[]; base: UnidadConvertible } | null {
  const origen = catalogo.porId.get(unidad.id);
  if (!origen || !esConvertible(origen)) return null;
  const cadena = catalogo.cadenas.get(origen.tipoMagnitud);
  const propia = cadena?.find((c) => c.unidad.id === origen.id);
  if (!cadena || !propia) return null;
  const base = cadena.find((c) => c.unidad.esBase) ?? cadena.find((c) => c.factor.equals(1)) ?? propia;
  return { factorOrigen: propia.factor, cadena, base };
}

/** `cadena` is largest-first. `valorBase` is non-negative and non-zero. */
function elegirEnCadena(valorBase: Decimal, cadena: readonly UnidadConvertible[]): UnidadConvertible {
  for (const candidata of cadena) {
    const valor = valorBase.div(candidata.factor);
    if (valor.greaterThanOrEqualTo(1) && valor.toDecimalPlaces(DECIMALES_AUTO).lessThan(LIMITE_ENTERO)) return candidata;
  }
  // None qualifies: the unit whose value lands closest (in orders of magnitude) to [1, 10000).
  let mejor = cadena[0]!;
  let mejorDistancia: Decimal | null = null;
  for (const candidata of cadena) {
    const valor = valorBase.div(candidata.factor);
    const distancia = valor.lessThan(1) ? Decimal.log10(new Decimal(1).div(valor)) : Decimal.log10(valor.div(LIMITE_ENTERO));
    if (mejorDistancia === null || distancia.lessThan(mejorDistancia)) {
      mejor = candidata;
      mejorDistancia = distancia;
    }
  }
  return mejor;
}

function redondear(valor: Decimal, decimales: number, simbolo: string): string {
  const redondeado = valor.toDecimalPlaces(decimales);
  if (redondeado.isZero() && !valor.isZero()) {
    const minimo = formatNumero(new Decimal(1).div(new Decimal(10).pow(decimales)));
    return `${valor.isNegative() ? "> -" : "< "}${minimo} ${simbolo}`.trim();
  }
  return `${formatNumero(redondeado)} ${simbolo}`.trim();
}
