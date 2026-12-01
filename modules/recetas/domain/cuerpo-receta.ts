import type { FormaFarmaceutica } from "./receta";
import { dec, type Decimal } from "@/shared/decimal";
import { normalizarTexto } from "./normalizar";
import type { AdvertenciaParser, BorradorItem } from "./borrador-receta";
import { colapsar, formatearNumeroEsAr, parsearDecimalEsAr } from "./texto-receta";

const UNIDADES_COMPONENTE = "mg|g|mcg|µg|μg|ml|u\\.i\\.|ui\\.|ui|%";
const RE_COMPONENTE = new RegExp(`^(.+?)\\s+(\\d+(?:[.,]\\d+)*)\\s*(${UNIDADES_COMPONENTE})$`, "i");
/** Matches any dose unit token in a line (used to distinguish drug lines from informational notes). */
export const RE_TOKEN_UNIDAD_DOSIS = new RegExp(`(?<![\\p{L}\\d])(?:${UNIDADES_COMPONENTE})(?![\\p{L}\\d])`, "iu");

const LEXICO_PRESENTACION: ReadonlyArray<{ patron: RegExp; forma: FormaFarmaceutica }> = [
  { patron: /^(?:comprimidos?|comps?)$/, forma: "COMPRIMIDO" },
  { patron: /^(?:capsulas?|caps?)$/, forma: "CAPSULA" },
  { patron: /^ovulos?$/, forma: "OVULO" },
  { patron: /^supositorios?$/, forma: "SUPOSITORIO" },
];
const RE_PRESENTACION = /^(\d+)\s+([a-z]+)$/;
const RE_PRESENTACION_INVERSA = /^([a-z]+)\s*(?::|\s+x)?\s*(\d+)$/;

const RE_FRACCION = /(^|\s)(media|½|1\/2)\s+dosis(\s|$)/;
const RE_CADA_N_HORAS = /\bcada\s+(\d+(?:[.,]\d+)?)\s*(?:horas?|hs?)\b\.?/;
const RES_POSOLOGIA: readonly RegExp[] = [
  RE_CADA_N_HORAS,
  /\b\d+\s+(?:vez|veces)\s+(?:al|por)\s+dia\b/,
  /\b\d+\s*x\s*dia\b/,
  /\b\d+\s*(?:comprimidos?|comps?|capsulas?|caps?)\s+(?:al|por)?\s*dia\b/,
  /\b(?:tomar|aplicar|administrar|colocar)\b/,
  /\b(?:en ayunas|antes de|despues de|al acostarse)\b/,
];
const RE_DURACION = /^tratamiento\s+por\s+(\d+)\s+dias?\b/;
const RE_DURACION_EN_INDICACION = /\b(?:x|por)\s*(\d+)\s*dias?\b/;

const RE_SEPARADOR = /^[\s\-_=–—.*]{3,}$/;
/** Tail of a wrapped component line (e.g. "30 mg" on its own line). */
const RE_SOLO_DOSIS = new RegExp(`^\\d+(?:[.,]\\d+)*\\s*(?:${UNIDADES_COMPONENTE})$`, "i");
const RE_TERMINA_EN_DOSIS = new RegExp(`\\d\\s*(?:${UNIDADES_COMPONENTE})$`, "i");

/** Splits "/" lists only when every part is a valid componente, leaving "1/2 dosis" and "5 mg/ml" intact. */
function separarComponentes(linea: string): string[] {
  const partes = linea.split("/").map((p) => colapsar(p).replace(/^-\s+/, ""));
  return partes.every((p) => clasificarRenglonCuerpo(p).clase === "componente") ? partes : [linea];
}

const FORMAS_PRESENTACION = "comprimidos?|comps?|c[áa]psulas?|caps?|[óo]vulos?|supositorios?";
const RE_PRESENTACION_CON_RESTO = new RegExp(`^(?:x\\s*)?(\\d+)\\s+(${FORMAS_PRESENTACION})\\b\\.?\\s*(.*)$`, "i");
const RE_COMPONENTE_CON_PRESENTACION = new RegExp(`^(.+?\\d\\s*(?:${UNIDADES_COMPONENTE}))\\s+x\\s*(\\d+\\s+(?:${FORMAS_PRESENTACION})\\b.*)$`, "i");

function separarPresentacion(linea: string): string[] {
  const conComponente = RE_COMPONENTE_CON_PRESENTACION.exec(linea);
  if (conComponente) return [colapsar(conComponente[1]!), ...separarPresentacion(conComponente[2]!)];
  const m = RE_PRESENTACION_CON_RESTO.exec(linea);
  if (!m) return [linea];
  const resto = colapsar(m[3]!).replace(/^\(\s*(.*?)\s*\)$/, "$1");
  return resto.length > 0 ? [`${m[1]} ${m[2]}`, resto] : [`${m[1]} ${m[2]}`];
}

/** Splits body at separator lines into items; always returns at least one block. */
export function separarBloquesCuerpo(lineas: readonly string[]): string[][] {
  const bloques: string[][] = [[]];
  for (const linea of lineas) {
    if (RE_SEPARADOR.test(colapsar(linea))) bloques.push([]);
    else bloques[bloques.length - 1]!.push(linea);
  }
  const conTexto = bloques.filter((b) => b.length > 0);
  return conTexto.length > 0 ? conTexto : [[]];
}

export function conItem(mensaje: string, numero: number, total: number): string {
  if (total <= 1) return mensaje;
  const sufijo = ` (ítem ${numero})`;
  return mensaje.endsWith(".") ? `${mensaje.slice(0, -1)}${sufijo}.` : `${mensaje}${sufijo}`;
}

function prepararRenglonesCuerpo(lineas: readonly string[]): string[] {
  const unidas: string[] = [];
  for (const linea of lineas.map(colapsar)) {
    if (RE_SEPARADOR.test(linea)) continue;
    const anterior = unidas[unidas.length - 1];
    if (anterior !== undefined && RE_SOLO_DOSIS.test(linea) && !RE_TERMINA_EN_DOSIS.test(anterior)) {
      unidas[unidas.length - 1] = `${anterior} ${linea}`;
      continue;
    }
    unidas.push(linea);
  }
  return unidas.flatMap(separarComponentes).flatMap(separarPresentacion);
}

export type ClaseRenglon =
  | { clase: "componente"; drogaTexto: string; cantidad: string; unidadTexto: string }
  | { clase: "presentacion"; cantidadUnidades: number; formaFarmaceutica: FormaFarmaceutica }
  | { clase: "indicacion"; fraccion: boolean; posologia: boolean; dias?: number }
  | { clase: "duracion"; dias: number }
  | { clase: "otro" };

/** First-match-wins classification; fraction and posología share `indicacion` because both can appear on one line. */
export function clasificarRenglonCuerpo(texto: string): ClaseRenglon {
  const original = colapsar(texto);
  const normalizado = normalizarTexto(original);

  const comp = RE_COMPONENTE.exec(original);
  if (comp) {
    const cantidad = parsearDecimalEsAr(comp[2]!);
    if (cantidad !== null && Number(cantidad) > 0) {
      return { clase: "componente", drogaTexto: colapsar(comp[1]!), cantidad, unidadTexto: comp[3]! };
    }
  }

  const pres = RE_PRESENTACION.exec(normalizado);
  const presInversa = pres ? null : RE_PRESENTACION_INVERSA.exec(normalizado);
  if (pres || presInversa) {
    const [numero, palabra] = pres ? [pres[1]!, pres[2]!] : [presInversa![2]!, presInversa![1]!];
    const forma = LEXICO_PRESENTACION.find((l) => l.patron.test(palabra))?.forma;
    const cantidadUnidades = Number(numero);
    if (forma && cantidadUnidades > 0) return { clase: "presentacion", cantidadUnidades, formaFarmaceutica: forma };
  }

  const fraccion = RE_FRACCION.test(normalizado);
  const posologia = RES_POSOLOGIA.some((re) => re.test(normalizado));
  if (fraccion || posologia) {
    const dias = Number(RE_DURACION_EN_INDICACION.exec(normalizado)?.[1] ?? 0);
    return dias > 0 ? { clase: "indicacion", fraccion, posologia, dias } : { clase: "indicacion", fraccion, posologia };
  }

  const dur = RE_DURACION.exec(normalizado);
  if (dur && Number(dur[1]) > 0) return { clase: "duracion", dias: Number(dur[1]) };

  return { clase: "otro" };
}

export interface ResultadoCuerpo {
  item: BorradorItem;
  advertencias: AdvertenciaParser[];
}

/** Builds one item from body lines (PDF-only "- " domicilio rule is handled in `parsearRcta`). */
export function parsearCuerpo(lineas: readonly string[]): ResultadoCuerpo {
  const item: BorradorItem = {
    formaFarmaceutica: null,
    cantidadUnidades: null,
    fraccionDosisPorUnidad: "1",
    posologia: null,
    duracionTratamientoDias: null,
    componentes: [],
  };
  const advertencias: AdvertenciaParser[] = [];
  let avisoMultiplesItems = false;
  const avisarMultiplesItems = (texto: string) => {
    if (avisoMultiplesItems) return;
    avisoMultiplesItems = true;
    advertencias.push({
      codigo: "MAS_DE_UN_ITEM",
      mensaje: `La receta parece tener más de un ítem (renglón «${texto}»). Se carga un único ítem: revisá los ítems.`,
      texto,
    });
  };

  prepararRenglonesCuerpo(lineas).forEach((texto) => {
    const c = clasificarRenglonCuerpo(texto);
    switch (c.clase) {
      case "componente":
        if (item.cantidadUnidades !== null) avisarMultiplesItems(texto);
        item.componentes.push({ drogaTexto: c.drogaTexto, cantidad: c.cantidad, unidadTexto: c.unidadTexto, modoExpresion: "POR_DOSIS" });
        return;
      case "presentacion":
        if (item.cantidadUnidades !== null) {
          avisarMultiplesItems(texto);
          return;
        }
        item.cantidadUnidades = c.cantidadUnidades;
        item.formaFarmaceutica = c.formaFarmaceutica;
        return;
      case "indicacion":
        if (c.fraccion) item.fraccionDosisPorUnidad = "0.5";
        if (c.posologia) item.posologia = item.posologia ? `${item.posologia}. ${texto}` : texto;
        if (c.dias !== undefined && item.duracionTratamientoDias === null) item.duracionTratamientoDias = c.dias;
        return;
      case "duracion":
        item.duracionTratamientoDias = c.dias;
        return;
      case "otro":
        advertencias.push({ codigo: "RENGLON_NO_RECONOCIDO", mensaje: `No se reconoció el renglón «${texto}». Revisalo y cargalo a mano si corresponde.`, texto });
        return;
    }
  });

  // Prescribed count is full doses; media dosis doubles units to make.
  if (item.cantidadUnidades !== null) item.cantidadUnidades = unidadesAElaborar(item.cantidadUnidades, item.fraccionDosisPorUnidad);

  const consistencia = controlarUnidadesVsDuracion(item);
  if (consistencia) advertencias.push(consistencia);

  return { item, advertencias };
}

/** Prescribed units / fraccion (30 comprimidos at media dosis -> 60). */
export function unidadesAElaborar(unidadesRecetadas: number, fraccionDosisPorUnidad: string): number {
  return dec(unidadesRecetadas).div(fraccionDosisPorUnidad).round().toNumber();
}

/** Warns (never blocks) if `24 / N` tomas/day disagrees with `duracionTratamientoDias`. */
export function controlarUnidadesVsDuracion(item: Pick<BorradorItem, "cantidadUnidades" | "posologia" | "duracionTratamientoDias">): AdvertenciaParser | null {
  if (item.cantidadUnidades === null || item.posologia === null || item.duracionTratamientoDias === null) return null;
  const cada = RE_CADA_N_HORAS.exec(normalizarTexto(item.posologia));
  if (!cada) return null;
  const horas = Number(parsearDecimalEsAr(cada[1]!));
  if (!(horas > 0)) return null;
  const tomasPorDia = 24 / horas;
  const diasQueAlcanzan = item.cantidadUnidades / tomasPorDia;
  if (Math.abs(diasQueAlcanzan - item.duracionTratamientoDias) < 1e-9) return null;
  return {
    codigo: "UNIDADES_VS_DURACION",
    mensaje: `Las unidades alcanzan para ${formatearNumeroEsAr(diasQueAlcanzan)} días; la receta indica ${item.duracionTratamientoDias}.`,
  };
}

const NUMEROS_EN_LETRAS: Readonly<Record<string, number>> = { una: 1, un: 1, dos: 2, tres: 3, cuatro: 4 };
const RE_VECES_POR_DIA = /\b(\d+|una|un|dos|tres|cuatro)\s*(?:(?:vez|veces)\s+(?:al|por)|x)\s*dia\b/;

export function tomasPorDiaDePosologia(posologia: string): Decimal | null {
  const texto = normalizarTexto(posologia);
  const cada = RE_CADA_N_HORAS.exec(texto);
  if (cada) {
    const horas = parsearDecimalEsAr(cada[1]!);
    return horas !== null && dec(horas).gt(0) ? dec(24).div(horas) : null;
  }
  const veces = RE_VECES_POR_DIA.exec(texto);
  if (!veces) return null;
  const n = NUMEROS_EN_LETRAS[veces[1]!] ?? Number(veces[1]);
  return n > 0 ? dec(n) : null;
}

export function dosisPorTomaDePosologia(posologia: string): Decimal {
  return RE_FRACCION.test(normalizarTexto(posologia)) ? dec("0.5") : dec(1);
}
