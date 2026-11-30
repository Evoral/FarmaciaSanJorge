/**
 * Pure digital receta PDF parser (openspec/specs/importacion-receta-pdf/spec.md).
 * Expects positioned text items in top-left origin coordinates and link URIs; does not match against catalog.
 */
import { MAX_DOMICILIO_PACIENTE, type FormaFarmaceutica } from "./receta";
import { dec, type Decimal } from "@/shared/decimal";
import { normalizarTexto } from "./normalizar";

/** PDF points, top-left origin with `y` growing downward (extraction layer converts from pdf.js/unpdf bottom-left origin). */
export interface TextItemLite {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LinkLite {
  uri: string;
}

export interface RecetaPdfInput {
  pages: TextItemLite[][];
  links: LinkLite[];
}

/** MISRX PDFs are read via QR API only, never from PDF text. */
export const CODIGOS_EMISOR = ["RCTA", "MISRX"] as const;
export type CodigoEmisor = (typeof CODIGOS_EMISOR)[number];

export type JurisdiccionMatriculaPdf = "NACIONAL" | "PROVINCIAL";

/** With 3+ words, last word is taken as apellido and `requiereConfirmacion` prompts the user to verify (spec "Separación de nombres"). */
export interface NombreSeparado {
  nombreCompleto: string;
  nombre: string;
  apellido: string;
  requiereConfirmacion: boolean;
}

export interface BorradorPaciente {
  nombre: NombreSeparado | null;
  dni: string | null;
  cuil: string | null;
  sexo: string | null;
  fechaNacimiento: string | null;
  nroCredencial: string | null;
}

export interface BorradorMedico {
  nombre: NombreSeparado | null;
  especialidad: string | null;
  matricula: string | null;
  matriculaJurisdiccion: JurisdiccionMatriculaPdf | null;
  direccionRegistrada: string | null;
  telefono: string | null;
  email: string | null;
}

export interface BorradorComponente {
  drogaTexto: string;
  cantidad: string;
  unidadTexto: string;
  /** Prescribed dose is always the full dose per unit (spec "Reglas del ítem"). */
  modoExpresion: "POR_DOSIS";
}

export interface BorradorItem {
  formaFarmaceutica: FormaFarmaceutica | null;
  /** Units to make, not prescribed count (e.g. 30 comprimidos at media dosis -> 60). */
  cantidadUnidades: number | null;
  /** "1" unless receta says media dosis / ½ dosis ("0.5", openspec/specs/ficha-tecnica/spec.md). */
  fraccionDosisPorUnidad: string;
  posologia: string | null;
  duracionTratamientoDias: number | null;
  componentes: BorradorComponente[];
}

export interface BorradorReceta {
  emisor: CodigoEmisor;
  nroRecetaEmisor: string;
  urlVerificacion: string | null;
  fechaPrescripcion: string | null;
  fechaValidaDesde: string | null;
  diagnosticoCodigo: string | null;
  diagnosticoDescripcion: string | null;
  /** Patient domicilio printed on receta (RCTA: "- " line after Rp./); never matched against or written to paciente. */
  domicilioPaciente: string | null;
  paciente: BorradorPaciente;
  medico: BorradorMedico;
  items: BorradorItem[];
}

/** `RENGLON_INFORMATIVO` and `DATO_NO_IMPORTADO` are QR-only; PDF never emits them. */
export type CodigoAdvertencia =
  | "RENGLON_NO_RECONOCIDO"
  | "UNIDADES_VS_DURACION"
  | "MAS_DE_UN_ITEM"
  | "DATO_FALTANTE"
  | "MATRICULA_DISTINTA"
  | "RENGLON_INFORMATIVO"
  | "DATO_NO_IMPORTADO";

export interface AdvertenciaParser {
  codigo: CodigoAdvertencia;
  mensaje: string;
  texto?: string;
}

export type CodigoErrorParser = "SIN_TEXTO" | "FORMATO_NO_RECONOCIDO" | "SIN_NRO_RECETA";

export interface ErrorParser {
  codigo: CodigoErrorParser;
  mensaje: string;
}

export type ResultadoParserReceta =
  | { ok: true; borrador: BorradorReceta; advertencias: AdvertenciaParser[] }
  | { ok: false; error: ErrorParser };

export const MENSAJES_ERROR_PARSER: Readonly<Record<CodigoErrorParser, string>> = {
  SIN_TEXTO: "El PDF no tiene texto legible (¿es una receta escaneada?). Solo se pueden importar recetas digitales.",
  FORMATO_NO_RECONOCIDO: "Formato de receta no reconocido.",
  SIN_NRO_RECETA: "No se encontró el número de receta del emisor, así que no se puede importar.",
};

export interface Segmento {
  texto: string;
  x: number;
  xFin: number;
}

export interface Renglon {
  pagina: number;
  y: number;
  texto: string;
  segmentos: Segmento[];
  items: TextItemLite[];
}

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

function formatearNumeroEsAr(valor: number): string {
  const redondeado = Math.round(valor * 100) / 100;
  return Number.isInteger(redondeado) ? String(redondeado) : String(redondeado).replace(".", ",");
}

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

export interface ContextoParser {
  renglones: Renglon[];
  links: readonly LinkLite[];
}

export interface EstrategiaEmisor {
  codigo: CodigoEmisor;
  detectar(ctx: ContextoParser): boolean;
  parsear(ctx: ContextoParser): ResultadoParserReceta;
}

const RE_REGISTRO_EMISOR = /\bRL-\d{4}-\d{9}\b/;
const RE_CONTACTO_MEDICO = /^(.+?)\s+Tel[ée]fono:?\s*([\d\s()+-]*\d)/i;

export function separarContactoMedico(texto: string): { direccion: string; telefono: string } | null {
  const m = RE_CONTACTO_MEDICO.exec(texto);
  return m ? { direccion: colapsar(m[1]!), telefono: colapsar(m[2]!) } : null;
}

const RE_EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
const RE_SOLO_TELEFONO = /^[\d\s()+-]*\d$/;
const RE_SEPARADORES_EXTREMOS = /^[\s/|,;-]+|[\s/|,;-]+$/g;

export interface ContactoMedico {
  direccion: string | null;
  telefono: string | null;
  email: string | null;
}

/** Parses `<dirección> Teléfono <número>` or `<email>/<teléfono>`; `null` if neither is present. */
export function leerContactoMedico(texto: string): ContactoMedico | null {
  const email = RE_EMAIL.exec(texto)?.[0] ?? null;
  if (email === null) {
    const contacto = separarContactoMedico(texto);
    return contacto ? { ...contacto, email: null } : null;
  }
  const resto = colapsar(texto.replace(email, " ").replace(RE_SEPARADORES_EXTREMOS, ""));
  const conEtiqueta = resto ? separarContactoMedico(resto) : null;
  if (conEtiqueta) return { ...conEtiqueta, email };
  const esTelefono = RE_SOLO_TELEFONO.test(resto) && resto.replace(/\D/g, "").length >= 6;
  return { direccion: esTelefono || !resto ? null : resto, telefono: esTelefono ? resto : null, email };
}

function esLinkDe(uri: string, host: string, prefijoPath: string): boolean {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  const hostname = url.hostname.toLowerCase();
  return (hostname === host || hostname.endsWith(`.${host}`)) && url.pathname.startsWith(prefijoPath);
}

function primerMatch(textos: Iterable<string>, re: RegExp): RegExpExecArray | null {
  for (const texto of textos) {
    const m = re.exec(texto);
    if (m) return m;
  }
  return null;
}

function* segmentosDe(renglones: readonly Renglon[]): Generator<string> {
  for (const r of renglones) for (const s of r.segmentos) yield s.texto;
}

function* textosDe(renglones: readonly Renglon[]): Generator<string> {
  for (const r of renglones) yield r.texto;
}

const RCTA_HOST = "verumrp.com.ar";
const RCTA_PATH = "/prescripcion/";

/** Re-checked on confirmation so only the emisor's own verification URL is stored and rendered. */
export function esUrlVerificacionDeEmisor(emisor: CodigoEmisor, uri: string): boolean {
  switch (emisor) {
    case "RCTA":
      return esLinkDe(uri, RCTA_HOST, RCTA_PATH);
    case "MISRX":
      return esLinkDe(uri, MISRX_HOST, MISRX_PATH);
  }
}

export const MISRX_HOST = "misrx.com.ar";
const MISRX_PATH = "/prestacion";

export function urlVerificacionMisrx(token: string): string {
  return `https://${MISRX_HOST}${MISRX_PATH}?token=${token}`;
}

export function urlVerificacionRcta(hash: string): string {
  return `https://${RCTA_HOST}${RCTA_PATH}${hash}`;
}

const RCTA_REGISTROS: readonly string[] = ["RL-2024-100292307"];

const RE_RP = /^Rp\.?\/?\s*(.*)$/i;
const RE_DIAGNOSTICO = /^Diagn[óo]stico:?\s*(.*)$/i;
const RE_DIAGNOSTICO_CODIGO = /^([A-Z][0-9]{2}(?:\.[0-9A-Z]{1,4})?)\s*-\s*(.+)$/;
const RE_FIN_CUERPO = /^(FIRMA Y SELLO|Este documento ha sido firmado|Dra?\.\s)/i;
const RE_ESPECIALIDAD = /^M[ÉE]DIC[OA]\s*-\s*(.+)$/i;
const RE_NRO_RECETA = /^\d{10,}$/;

function parsearRcta(ctx: ContextoParser): ResultadoParserReceta {
  const { renglones } = ctx;
  const advertencias: AdvertenciaParser[] = [];

  const iRp = renglones.findIndex((r) => RE_RP.test(r.texto) && /^rp\b/i.test(r.texto));
  const encabezado = iRp >= 0 ? renglones.slice(0, iRp) : renglones;

  // Left half only: top row also has the paciente's CUIL barcode on the right, and some PDFs print two copies side by side.
  const bordeDerecho = Math.max(...renglones.flatMap((r) => r.items.map((i) => i.x + i.width)));
  const esNroReceta = (i: TextItemLite) => RE_NRO_RECETA.test(i.str.trim()) && i.x < bordeDerecho / 2;
  const textoIzquierdo = (r: Renglon) => colapsar(r.segmentos.filter((s) => s.x < bordeDerecho / 2).map((s) => s.texto).join(" "));
  const renglonNro = encabezado.find((r) => r.items.some(esNroReceta));
  const candidatos = (renglonNro?.items ?? []).filter(esNroReceta).sort((a, b) => a.x - b.x);
  const nroRecetaEmisor = candidatos[0]?.str.trim() ?? null;
  if (nroRecetaEmisor === null) {
    return { ok: false, error: { codigo: "SIN_NRO_RECETA", mensaje: MENSAJES_ERROR_PARSER.SIN_NRO_RECETA } };
  }

  const urlVerificacion = ctx.links.find((l) => esLinkDe(l.uri, RCTA_HOST, RCTA_PATH))?.uri ?? null;

  const creada = primerMatch(segmentosDe(encabezado), /Creada:\s*(\d{1,2}\/\d{1,2}\/\d{4})/i);
  const validaDesde = primerMatch(segmentosDe(encabezado), /V[áa]lida\s+desde:\s*(\d{1,2}\/\d{1,2}\/\d{4})/i);
  const fechaPrescripcion = creada ? parsearFechaDdMmAaaa(creada[1]!) : null;
  const fechaValidaDesde = validaDesde ? parsearFechaDdMmAaaa(validaDesde[1]!) : null;

  const pacienteNombre = primerMatch(segmentosDe(encabezado), /^Paciente:\s*(.+)$/i);
  const dni = primerMatch(segmentosDe(encabezado), /\bDNI:\s*([\d.]+)/i);
  const cuil = primerMatch(segmentosDe(encabezado), /\bCUIL:\s*([\d-]+)/i);
  const sexo = primerMatch(segmentosDe(encabezado), /^Sexo:\s*(.+)$/i);
  const nacimiento = primerMatch(segmentosDe(encabezado), /F\.?\s*Nac(?:imiento|\.)?:\s*(\d{1,2}\/\d{1,2}\/\d{4})/i);
  const credencial = primerMatch(segmentosDe(encabezado), /\bN\S{0,2}\s*Credencial:\s*(\S+)/i);
  const paciente: BorradorPaciente = {
    nombre: pacienteNombre ? separarNombre(pacienteNombre[1]!) : null,
    dni: dni ? dni[1]!.replace(/\D/g, "") : null,
    cuil: cuil ? cuil[1]!.replace(/\D/g, "") : null,
    sexo: sexo ? colapsar(sexo[1]!) : null,
    fechaNacimiento: nacimiento ? parsearFechaDdMmAaaa(nacimiento[1]!) : null,
    nroCredencial: credencial ? credencial[1]! : null,
  };

  let medicoNombre: NombreSeparado | null = null;
  let especialidad: string | null = null;
  const iEspecialidad = encabezado.findIndex((r) => r.segmentos.some((s) => RE_ESPECIALIDAD.test(s.texto)));
  if (iEspecialidad >= 0) {
    const segEsp = encabezado[iEspecialidad]!.segmentos.find((s) => RE_ESPECIALIDAD.test(s.texto))!;
    especialidad = colapsar(RE_ESPECIALIDAD.exec(segEsp.texto)![1]!);
    const centroEsp = (segEsp.x + segEsp.xFin) / 2;
    for (let i = iEspecialidad - 1; i >= 0; i--) {
      const candidatosNombre = encabezado[i]!.segmentos.filter((s) => !/^[\d\s]+$/.test(s.texto));
      if (candidatosNombre.length === 0) continue;
      candidatosNombre.sort((a, b) => Math.abs((a.x + a.xFin) / 2 - centroEsp) - Math.abs((b.x + b.xFin) / 2 - centroEsp));
      medicoNombre = separarNombre(candidatosNombre[0]!.texto.replace(/^Dra?\.\s*/i, ""));
      break;
    }
  }

  let matricula: string | null = null;
  let matriculaJurisdiccion: JurisdiccionMatriculaPdf | null = null;
  const matEncabezado = primerMatch(segmentosDe(encabezado), /Matr[íi]cula\s*(Prov|Nac)\.?\s*:?\s*([A-Z0-9][A-Z0-9./-]*)/i);
  const matPie = primerMatch(segmentosDe(iRp >= 0 ? renglones.slice(iRp) : renglones), /^(MP|MN)\.?\s*:?\s*(\d[\d./-]*)$/i);
  const matriculaPie = matPie ? matPie[2]!.replace(/[./-]+$/, "") : null;
  if (matEncabezado) {
    matriculaJurisdiccion = /^nac/i.test(matEncabezado[1]!) ? "NACIONAL" : "PROVINCIAL";
    matricula = matEncabezado[2]!.replace(/[./-]+$/, "");
    if (matriculaPie !== null && matriculaPie.toUpperCase() !== matricula.toUpperCase()) {
      advertencias.push({
        codigo: "MATRICULA_DISTINTA",
        mensaje: `La matrícula del encabezado (${matricula}) no coincide con la del pie de la receta (${matriculaPie}). Se usa la del encabezado: verificala.`,
      });
    }
  } else if (matPie) {
    matriculaJurisdiccion = matPie[1]!.toUpperCase() === "MN" ? "NACIONAL" : "PROVINCIAL";
    matricula = matriculaPie;
  }

  let diagnosticoCodigo: string | null = null;
  let diagnosticoDescripcion: string | null = null;
  let domicilioPaciente: string | null = null;
  let items: BorradorItem[] = [];
  let finCuerpo = renglones.length;
  if (iRp >= 0) {
    const lineas: string[] = [];
    const restoRp = RE_RP.exec(textoIzquierdo(renglones[iRp]!))?.[1]?.trim() ?? "";
    if (restoRp.length > 0) lineas.push(restoRp);
    for (let i = iRp + 1; i < renglones.length; i++) {
      const texto = textoIzquierdo(renglones[i]!);
      if (texto.length === 0) continue;
      const diag = RE_DIAGNOSTICO.exec(texto);
      if (diag) {
        finCuerpo = i + 1;
        const valor = colapsar(diag[1]!);
        const conCodigo = RE_DIAGNOSTICO_CODIGO.exec(valor);
        if (conCodigo) {
          diagnosticoCodigo = conCodigo[1]!;
          diagnosticoDescripcion = colapsar(conCodigo[2]!);
        } else if (valor.length > 0) {
          diagnosticoDescripcion = valor;
        }
        break;
      }
      if (RE_FIN_CUERPO.test(renglones[i]!.segmentos[0]!.texto)) {
        finCuerpo = i;
        break;
      }
      lineas.push(texto);
    }
    const bloques = separarBloquesCuerpo(lineas);
    // First "- " line without a dose unit right after Rp./ is patient domicilio (PDF only).
    const primera = bloques[0]![0] ?? "";
    if (RE_GUION_INICIAL.test(primera) && !RE_TOKEN_UNIDAD_DOSIS.test(primera)) {
      domicilioPaciente = domicilioDesdeRenglon(primera);
      bloques[0]!.shift();
      if (bloques[0]!.length === 0 && bloques.length > 1) bloques.shift();
    }
    items = bloques.map((bloque, i) => {
      const cuerpo = parsearCuerpo(bloque);
      advertencias.push(...cuerpo.advertencias.map((a) => ({ ...a, mensaje: conItem(a.mensaje, i + 1, bloques.length) })));
      return cuerpo.item;
    });
  }

  let contacto: ContactoMedico | null = null;
  for (const texto of textosDe(renglones.slice(finCuerpo))) {
    contacto = leerContactoMedico(texto);
    if (contacto) break;
  }

  const medico: BorradorMedico = {
    nombre: medicoNombre,
    especialidad,
    matricula,
    matriculaJurisdiccion,
    direccionRegistrada: contacto?.direccion ?? null,
    telefono: contacto?.telefono ?? null,
    email: contacto?.email ?? null,
  };

  if (items.length === 0) {
    items = [{ formaFarmaceutica: null, cantidadUnidades: null, fraccionDosisPorUnidad: "1", posologia: null, duracionTratamientoDias: null, componentes: [] }];
  }

  const faltante = (mensaje: string) => advertencias.push({ codigo: "DATO_FALTANTE", mensaje });
  if (!paciente.nombre) faltante("No se encontró el nombre del paciente.");
  if (!medicoNombre) faltante("No se encontró el nombre del médico.");
  if (!matricula) faltante("No se encontró la matrícula del médico.");
  if (!fechaPrescripcion) faltante("No se encontró la fecha de creación de la receta.");
  if (iRp < 0) faltante("No se encontró el cuerpo de la receta (Rp./).");
  else {
    items.forEach((item, i) => {
      if (item.componentes.length === 0) faltante(conItem("No se encontraron componentes con su dosis.", i + 1, items.length));
      if (item.cantidadUnidades === null) faltante(conItem("No se encontró la cantidad de unidades (por ejemplo, «30 comprimidos»).", i + 1, items.length));
    });
  }

  return {
    ok: true,
    borrador: {
      emisor: "RCTA",
      nroRecetaEmisor,
      urlVerificacion,
      fechaPrescripcion,
      fechaValidaDesde,
      diagnosticoCodigo,
      diagnosticoDescripcion,
      domicilioPaciente,
      paciente,
      medico,
      items,
    },
    advertencias,
  };
}

export const ESTRATEGIA_RCTA: EstrategiaEmisor = {
  codigo: "RCTA",
  detectar: (ctx) =>
    ctx.links.some((l) => esLinkDe(l.uri, RCTA_HOST, RCTA_PATH)) ||
    ctx.renglones.some((r) => {
      const registro = RE_REGISTRO_EMISOR.exec(r.texto);
      return registro !== null && RCTA_REGISTROS.includes(registro[0]);
    }),
  parsear: parsearRcta,
};

/** Tried in order; add a new emisor as its own strategy rather than branching inside another. */
export const ESTRATEGIAS_EMISOR: readonly EstrategiaEmisor[] = [ESTRATEGIA_RCTA];

export function parsearRecetaPdf(input: RecetaPdfInput, estrategias: readonly EstrategiaEmisor[] = ESTRATEGIAS_EMISOR): ResultadoParserReceta {
  const renglones = input.pages.flatMap((items, pagina) => agruparRenglones(items, pagina));
  if (renglones.length === 0) {
    return { ok: false, error: { codigo: "SIN_TEXTO", mensaje: MENSAJES_ERROR_PARSER.SIN_TEXTO } };
  }
  const ctx: ContextoParser = { renglones, links: input.links };
  const estrategia = estrategias.find((e) => e.detectar(ctx));
  if (!estrategia) {
    return { ok: false, error: { codigo: "FORMATO_NO_RECONOCIDO", mensaje: MENSAJES_ERROR_PARSER.FORMATO_NO_RECONOCIDO } };
  }
  return estrategia.parsear(ctx);
}
