import { MAX_DOMICILIO_PACIENTE } from "./receta";
import type { NombreSeparado, Renglon, Segmento, TextItemLite } from "./borrador-receta";

function mediana(valores: number[]): number {
  if (valores.length === 0) return 0;
  const ordenados = [...valores].sort((a, b) => a - b);
  const medio = Math.floor(ordenados.length / 2);
  return ordenados.length % 2 === 1 ? ordenados[medio]! : (ordenados[medio - 1]! + ordenados[medio]!) / 2;
}

export function colapsar(texto: string): string {
  return texto.replace(/\s+/g, " ").trim();
}

/** Leading "- " line in RCTA body = patient domicilio. */
export const RE_GUION_INICIAL = /^-\s/;

export function domicilioDesdeRenglon(linea: string): string | null {
  return colapsar(linea.replace(/^-\s+/, "")).slice(0, MAX_DOMICILIO_PACIENTE) || null;
}

function centroVertical(item: TextItemLite): number {
  return item.y + item.height / 2;
}

function construirRenglon(items: TextItemLite[], pagina: number): Renglon {
  const ordenados = [...items].sort((a, b) => a.x - b.x);
  // Gap > ~1.2 line heights starts a new column segment.
  const umbralSegmento = Math.max(6, mediana(ordenados.map((i) => i.height)) * 1.2);
  const segmentos: Segmento[] = [];
  let actual: { partes: string[]; x: number; xFin: number } | null = null;
  for (const item of ordenados) {
    if (actual && item.x - actual.xFin <= umbralSegmento) {
      actual.partes.push(item.str);
      actual.xFin = Math.max(actual.xFin, item.x + item.width);
    } else {
      if (actual) segmentos.push({ texto: colapsar(actual.partes.join(" ")), x: actual.x, xFin: actual.xFin });
      actual = { partes: [item.str], x: item.x, xFin: item.x + item.width };
    }
  }
  if (actual) segmentos.push({ texto: colapsar(actual.partes.join(" ")), x: actual.x, xFin: actual.xFin });

  return {
    pagina,
    y: centroVertical(ordenados[0]!),
    texto: colapsar(ordenados.map((i) => i.str).join(" ")),
    segmentos,
    items: ordenados,
  };
}

/** Groups items by vertical center (tolerance `max(2, medianHeight * 0.6)`) so mixed font sizes stay on one line. */
export function agruparRenglones(items: readonly TextItemLite[], pagina = 0): Renglon[] {
  const visibles = items.filter((i) => i.str.trim().length > 0);
  if (visibles.length === 0) return [];
  const tolerancia = Math.max(2, mediana(visibles.map((i) => i.height)) * 0.6);
  const ordenados = [...visibles].sort((a, b) => centroVertical(a) - centroVertical(b) || a.x - b.x);

  const grupos: TextItemLite[][] = [];
  let ancla = Number.NEGATIVE_INFINITY;
  for (const item of ordenados) {
    const centro = centroVertical(item);
    if (grupos.length === 0 || centro - ancla > tolerancia) {
      grupos.push([item]);
      ancla = centro;
    } else {
      grupos[grupos.length - 1]!.push(item);
    }
  }
  return grupos.map((g) => construirRenglon(g, pagina));
}

/** Parses es-AR numbers ("0,3" -> "0.3", "1.000" -> "1000", "1.5" -> "1.5"); returns `null` if not a number. */
export function parsearDecimalEsAr(texto: string): string | null {
  const t = texto.trim();
  let normalizado: string;
  if (/^\d{1,3}(\.\d{3})*,\d+$/.test(t) || /^\d+,\d+$/.test(t)) {
    normalizado = t.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
    normalizado = t.replace(/\./g, "");
  } else if (/^\d+(\.\d+)?$/.test(t)) {
    normalizado = t;
  } else {
    return null;
  }
  const [entero, decimales] = normalizado.split(".") as [string, string | undefined];
  const enteroLimpio = entero.replace(/^0+(?=\d)/, "");
  const decimalesLimpios = decimales?.replace(/0+$/, "") ?? "";
  return decimalesLimpios.length > 0 ? `${enteroLimpio}.${decimalesLimpios}` : enteroLimpio;
}

export function parsearFechaDdMmAaaa(texto: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(texto.trim());
  if (!m) return null;
  const dia = Number(m[1]);
  const mes = Number(m[2]);
  const anio = Number(m[3]);
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  if (fecha.getUTCFullYear() !== anio || fecha.getUTCMonth() !== mes - 1 || fecha.getUTCDate() !== dia) return null;
  return `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
}

export function separarNombre(completo: string): NombreSeparado | null {
  const nombreCompleto = colapsar(completo);
  if (nombreCompleto.length === 0) return null;
  const palabras = nombreCompleto.split(" ");
  if (palabras.length === 1) {
    return { nombreCompleto, nombre: "", apellido: palabras[0]!, requiereConfirmacion: true };
  }
  return {
    nombreCompleto,
    nombre: palabras.slice(0, -1).join(" "),
    apellido: palabras[palabras.length - 1]!,
    requiereConfirmacion: palabras.length > 2,
  };
}

export function formatearNumeroEsAr(valor: number): string {
  const redondeado = Math.round(valor * 100) / 100;
  return Number.isInteger(redondeado) ? String(redondeado) : String(redondeado).replace(".", ",");
}
