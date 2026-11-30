/**
 * Parser for Crystal Reports "LISTADO DE PRECIOS: CATALOGO" (openspec/specs/costos-proveedor/spec.md R16b, R16c).
 * Export places some values one column off their header, so fields are read from the header column or an adjacent
 * one; `/000` is the base product, any other suffix is a presentation.
 */
import { dec } from "@/shared/decimal";
import { ValidationError } from "@/shared/errors";
import { MAX_FILAS_LISTA } from "../archivo-lista";
import { colapsarEspacios, detectarPresentacion, estaVacia, MENSAJES_PARSER_LISTA, normalizarCelda, precioDe } from "./lista-xlsx-crystal";
import type { CeldaCruda, CodigoUnidadLista, FilaCruda, FilaListaLeida, ResultadoParseoLista, UnidadListaLeida } from "./lista-xlsx-crystal";

const COLUMNAS = { codigo: "codigo producto", descripcion: "descripcion", um: "um", precio: "precio", tipoIva: "tipo iva" } as const;
type Columnas = Record<keyof typeof COLUMNAS, number>;

const CODIGO_PRODUCTO = /^\d+\/\d+$/;
const SUFIJO_BASE = "/000";

const UNIDAD_DE_UM: Readonly<Record<string, CodigoUnidadLista>> = { kg: "KILOGRAMO", g: "GRAMO", l: "LITRO", un: "UNIDAD", mi: "UNIDAD" };
const UM_MILLAR = "mi";
const UNIDADES_POR_MILLAR = 1000;

const TIPO_IVA_EXENTO = "e";
const ALICUOTA_EXENTO = "0";

function columnasDe(fila: FilaCruda | undefined): Columnas | null {
  const celdas = (fila ?? []).map(normalizarCelda);
  const columnas = Object.fromEntries(Object.entries(COLUMNAS).map(([campo, titulo]) => [campo, celdas.indexOf(titulo)])) as Columnas;
  return Object.values(columnas).every((indice) => indice !== -1) ? columnas : null;
}

export function esListaCatalogo(filas: readonly FilaCruda[]): boolean {
  return filas.some((fila) => columnasDe(fila) !== null);
}

function tieneValor(celda: CeldaCruda | undefined): boolean {
  return celda !== null && celda !== undefined && !(typeof celda === "string" && celda.trim() === "");
}

function celdaCercana(fila: FilaCruda, columna: number, acepta: (celda: CeldaCruda) => boolean): CeldaCruda {
  for (const c of [columna, columna - 1, columna + 1]) {
    const celda = fila[c];
    if (celda !== undefined && tieneValor(celda) && acepta(celda)) return celda;
  }
  return null;
}

const esTexto = (celda: CeldaCruda) => typeof celda === "string";
const esPrecio = (celda: CeldaCruda) => typeof celda === "number" || (typeof celda === "string" && precioDe(celda) !== null);

function textoCercano(fila: FilaCruda, columna: number): string {
  const celda = celdaCercana(fila, columna, esTexto);
  return typeof celda === "string" ? colapsarEspacios(celda) : "";
}

function unidadDe(um: string): UnidadListaLeida {
  const clave = um.toLowerCase();
  return { um, codigo: UNIDAD_DE_UM[clave] ?? null, porMillar: clave === UM_MILLAR };
}

export function parsearListaCatalogo(filas: readonly FilaCruda[]): ResultadoParseoLista {
  const indiceEncabezado = filas.findIndex((fila) => columnasDe(fila) !== null);
  if (indiceEncabezado === -1) throw new ValidationError(MENSAJES_PARSER_LISTA.sinEncabezado);
  const columnas = columnasDe(filas[indiceEncabezado])!;

  const leidas: FilaListaLeida[] = [];
  let descartadas = 0;

  for (let indice = indiceEncabezado + 1; indice < filas.length; indice++) {
    const fila = filas[indice] ?? [];
    if (estaVacia(fila) || columnasDe(fila) !== null) continue;

    const codigo = textoCercano(fila, columnas.codigo);
    if (!CODIGO_PRODUCTO.test(codigo)) {
      descartadas += 1;
      continue;
    }

    if (leidas.length >= MAX_FILAS_LISTA) throw new ValidationError(MENSAJES_PARSER_LISTA.demasiadasFilas);
    const descripcion = textoCercano(fila, columnas.descripcion);
    const unidadLista = unidadDe(textoCercano(fila, columnas.um));
    const precio = precioDe(celdaCercana(fila, columnas.precio, esPrecio));
    const tipoIva = textoCercano(fila, columnas.tipoIva).toLowerCase();
    leidas.push({
      numeroFila: indice + 1,
      descripcion,
      precio: precio !== null && unidadLista.porMillar ? dec(precio).dividedBy(UNIDADES_POR_MILLAR).toFixed() : precio,
      presentacion: codigo.endsWith(SUFIJO_BASE) ? null : (detectarPresentacion(descripcion) ?? `código ${codigo}`),
      unidadLista,
      alicuotaIva: tipoIva === TIPO_IVA_EXENTO ? ALICUOTA_EXENTO : null,
    });
  }

  return { filas: leidas, descartadas };
}
