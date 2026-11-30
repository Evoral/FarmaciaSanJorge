/**
 * Post-save generation notices (openspec/specs/presupuesto-receta/spec.md).
 * Encoded as closed-list codes in redirect URLs (no free text or personal data);
 * `volverA` is restricted to internal `/preparaciones/...` paths to prevent open redirects.
 */
import { CODIGOS_FICHA_NO_GENERABLE } from "@/modules/elaboracion/domain/ficha-no-generable";
import type { CodigoFichaNoGenerable } from "@/modules/elaboracion/domain/ficha-no-generable";
import { mensajeParaCodigoValidacion } from "@/modules/elaboracion/domain/mensajes-validacion";

export const PARAM_AVISO = "aviso";
export const PARAM_REGISTRADA = "registrada";
export const PARAM_GUARDADA = "guardada";

/** Absolute internal path under /preparaciones: plain segments only -- no `//`, `..`, `\`, scheme, query or fragment. */
const RETORNO_EDICION = /^\/preparaciones(?:\/[A-Za-z0-9_-]+)+$/;

export function retornoDeEdicion(valor: unknown): string | null {
  return typeof valor === "string" && valor.length <= 200 && RETORNO_EDICION.test(valor) ? valor : null;
}

export type TipoAviso = "ficha" | "cotizacion";
export type CodigoAviso = CodigoFichaNoGenerable | "SIN_REGLA_PRECIO" | "SIN_FICHA" | "SIN_COSTO_PROVEEDOR" | "ERROR";

const CODIGOS_AVISO: readonly CodigoAviso[] = [...CODIGOS_FICHA_NO_GENERABLE, "SIN_REGLA_PRECIO", "SIN_FICHA", "SIN_COSTO_PROVEEDOR", "ERROR"];

export interface AvisoGeneracion {
  tipo: TipoAviso;
  /** 1-based, in the order the receta's detail page lists its items. */
  item: number;
  codigo: CodigoAviso;
}

export function esCodigoAviso(codigo: string): codigo is CodigoAviso {
  return (CODIGOS_AVISO as readonly string[]).includes(codigo);
}

function agregarAvisos(params: URLSearchParams, avisos: readonly AvisoGeneracion[]): URLSearchParams {
  for (const a of avisos) params.append(PARAM_AVISO, `${a.tipo === "ficha" ? "f" : "c"}${a.item}-${a.codigo}`);
  return params;
}

export function codificarAvisos(avisos: readonly AvisoGeneracion[]): string {
  if (avisos.length === 0) return "";
  return `?${agregarAvisos(new URLSearchParams(), avisos).toString()}`;
}

export function urlTrasRegistrar(recetaId: string, avisos: readonly AvisoGeneracion[]): string {
  const params = new URLSearchParams({ [PARAM_REGISTRADA]: recetaId });
  return `/recetas?${agregarAvisos(params, avisos).toString()}`;
}

export function urlTrasEditar(recetaId: string, avisos: readonly AvisoGeneracion[], volverA: string | null = null): string {
  if (volverA) return `${volverA}?${agregarAvisos(new URLSearchParams({ [PARAM_GUARDADA]: "1" }), avisos).toString()}`;
  return `/recetas/${recetaId}${codificarAvisos(avisos)}`;
}

export function decodificarAvisos(valor: string | string[] | undefined, cantidadItems: number): AvisoGeneracion[] {
  const crudos = valor === undefined ? [] : Array.isArray(valor) ? valor : [valor];
  const avisos: AvisoGeneracion[] = [];
  for (const crudo of crudos.slice(0, 50)) {
    const m = /^([fc])(\d{1,3})-([A-Z0-9_]{1,40})$/.exec(crudo);
    if (!m) continue;
    const item = Number(m[2]);
    if (item < 1 || item > cantidadItems || !esCodigoAviso(m[3]!)) continue;
    avisos.push({ tipo: m[1] === "f" ? "ficha" : "cotizacion", item, codigo: m[3] });
  }
  return avisos;
}

function motivo(codigo: CodigoAviso): string {
  switch (codigo) {
    case "SIN_UNIDAD_BASE":
      return "falta configurar la unidad de medida base de alguna magnitud";
    case "DATOS_INVALIDOS":
      return "el ítem tiene datos inválidos para generar la ficha técnica";
    case "SIN_REGLA_PRECIO":
      return "no hay regla de precios configurada";
    case "SIN_FICHA":
      return "el ítem no tiene ficha técnica";
    case "SIN_COSTO_PROVEEDOR":
      return "alguna droga no tiene precio cargado en costos de proveedor";
    case "ERROR":
      return "ocurrió un error inesperado";
    default:
      return mensajeParaCodigoValidacion(codigo).replace(/\.$/, "");
  }
}

export function mensajeAviso(aviso: AvisoGeneracion): string {
  return aviso.tipo === "ficha"
    ? `No se pudo generar la ficha técnica del ítem ${aviso.item}: ${motivo(aviso.codigo)}. Podés generarla desde la receta.`
    : `No se pudo calcular la cotización del ítem ${aviso.item}: ${motivo(aviso.codigo)}. Podés calcularla desde la receta.`;
}
