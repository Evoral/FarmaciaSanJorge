/**
 * Parser for Crystal Reports "Lista de medicamentos" (openspec/specs/costos-proveedor/spec.md R16).
 * Control markers (`Sicotrop L4`, `Sedronar L2`) are kept in descriptions; row numbers are 1-based sheet rows so messages match Excel.
 */
import { dec } from "@/shared/decimal";
import { ValidationError } from "@/shared/errors";
import { parsearDecimalEsAr } from "@/modules/recetas/domain/receta-pdf-parser";
import { MAX_FILAS_LISTA } from "../archivo-lista";

export type CeldaCruda = string | number | null;
export type FilaCruda = readonly CeldaCruda[];

export interface FilaListaLeida {
  numeroFila: number;
  descripcion: string;
  precio: string | null;
  presentacion: string | null;
  unidadLista?: UnidadListaLeida | null;
  alicuotaIva?: string | null;
}

export type CodigoUnidadLista = "KILOGRAMO" | "GRAMO" | "LITRO" | "UNIDAD";

export interface UnidadListaLeida {
  um: string;
  codigo: CodigoUnidadLista | null;
  porMillar: boolean;
}

export interface ResultadoParseoLista {
  filas: FilaListaLeida[];
  descartadas: number;
}

export const MENSAJES_PARSER_LISTA = {
  sinEncabezado:
    "No se encontró la fila de encabezado en la hoja: ni DESCRIPCION y PRECIO (lista de medicamentos) ni Codigo Producto, Descripción, UM, Precio y Tipo Iva (listado de precios: catálogo). ¿Es una lista de precios del proveedor?",
  /** Must match `MAX_FILAS_LISTA` (asserted by parser test). */
  demasiadasFilas: "La hoja tiene más de 5.000 filas de productos; no parece una lista de precios.",
} as const;

export function normalizarCelda(celda: CeldaCruda | undefined): string {
  if (typeof celda !== "string") return "";
  return celda
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function colapsarEspacios(texto: string): string {
  return texto.replace(/\s+/g, " ").trim();
}

function textoDe(celda: CeldaCruda | undefined): string {
  if (typeof celda === "string") return colapsarEspacios(celda);
  if (typeof celda === "number" && Number.isFinite(celda)) return String(celda);
  return "";
}

export function estaVacia(fila: FilaCruda): boolean {
  return fila.every((celda) => celda === null || celda === undefined || (typeof celda === "string" && celda.trim() === ""));
}

const PIE_DE_PAGINA = /^page\s+\d+\s+of\s+\d+$/i;

function esPieDePagina(fila: FilaCruda): boolean {
  return fila.some((celda) => typeof celda === "string" && PIE_DE_PAGINA.test(celda.trim()));
}

function esFilaDeCostoPreparacion(descripcion: string): boolean {
  return normalizarCelda(descripcion) === "costo preparacion";
}

const ENVASES = "Bid[oó]n|Tambor|Pet|Cu[ñn]ete|Bolsa|Frasco|Caja|Bols[ií]n|Balde|Pote|Bote|Lata|Sobre|Sachet|Envase";

/** Envase word is optional because lists also have bare "X 0.500", or a stray dot ("ACEITE DE GIRASOL . X 1"). */
const SUFIJO_PRESENTACION = new RegExp(`\\s+(?:(?:${ENVASES})\\s+|\\.\\s+)?X\\s*\\d+(?:[.,]\\d+)?\\s*$`, "iu");

/** Standalone `X` ("A X B" dimensions) so `... 2.50 CM X 4 M` is not treated as a presentation. */
const X_SUELTA = /(?:^|\s)X(?:\s|$)/i;

/** R16: intentional limitation — a material whose own name has a standalone " X " is treated as a base row (and vice versa). */
export function detectarPresentacion(descripcion: string): string | null {
  const coincidencia = SUFIJO_PRESENTACION.exec(descripcion);
  if (!coincidencia) return null;
  const antes = descripcion.slice(0, coincidencia.index);
  if (antes.trim() === "" || X_SUELTA.test(antes)) return null;
  return colapsarEspacios(coincidencia[0]).replace(/^\.\s*/, "");
}

/** 15 significant digits: what Excel keeps of a double, stripping IEEE-754 noise without rounding prices. */
const DIGITOS_SIGNIFICATIVOS = 15;

export function precioDe(celda: CeldaCruda | undefined): string | null {
  if (typeof celda === "number") {
    if (!Number.isFinite(celda)) return null;
    const valor = dec(celda).toSignificantDigits(DIGITOS_SIGNIFICATIVOS);
    // decimal.js keeps the sign of a negative zero ("-0").
    return valor.isZero() ? "0" : valor.toFixed();
  }
  if (typeof celda === "string") {
    const texto = celda.trim().replace(/^\$\s*/, "");
    return texto === "" ? null : parsearDecimalEsAr(texto);
  }
  return null;
}

interface Encabezado {
  indice: number;
  columnaDescripcion: number;
  columnaPrecio: number;
}

function buscarEncabezado(filas: readonly FilaCruda[]): Encabezado | null {
  for (let indice = 0; indice < filas.length; indice++) {
    const celdas = (filas[indice] ?? []).map(normalizarCelda);
    const columnaDescripcion = celdas.indexOf("descripcion");
    const columnaPrecio = celdas.indexOf("precio");
    if (columnaDescripcion !== -1 && columnaPrecio !== -1) return { indice, columnaDescripcion, columnaPrecio };
  }
  return null;
}

export function parsearListaCrystal(filas: readonly FilaCruda[]): ResultadoParseoLista {
  const encabezado = buscarEncabezado(filas);
  if (!encabezado) throw new ValidationError(MENSAJES_PARSER_LISTA.sinEncabezado);
  const { indice: indiceEncabezado, columnaDescripcion, columnaPrecio } = encabezado;

  const leidas: FilaListaLeida[] = [];
  let descartadas = 0;

  for (let indice = indiceEncabezado + 1; indice < filas.length; indice++) {
    const fila = filas[indice] ?? [];
    if (estaVacia(fila)) continue;
    if (normalizarCelda(fila[columnaDescripcion]) === "descripcion" && normalizarCelda(fila[columnaPrecio]) === "precio") continue;

    const descripcion = textoDe(fila[columnaDescripcion]);
    if (esPieDePagina(fila) || descripcion === "" || esFilaDeCostoPreparacion(descripcion)) {
      descartadas += 1;
      continue;
    }

    if (leidas.length >= MAX_FILAS_LISTA) throw new ValidationError(MENSAJES_PARSER_LISTA.demasiadasFilas);
    leidas.push({ numeroFila: indice + 1, descripcion, precio: precioDe(fila[columnaPrecio]), presentacion: detectarPresentacion(descripcion) });
  }

  return { filas: leidas, descartadas };
}
