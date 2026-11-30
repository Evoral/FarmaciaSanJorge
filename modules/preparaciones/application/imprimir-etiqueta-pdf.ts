/**
 * Renders the etiqueta PDF on the tenant's sheet (openspec/specs/hoja-etiquetas/spec.md).
 * Resolves sheet, size, and cell BEFORE marking as printed (R7), and prints the persisted `etiqueta.contenido`
 * snapshot so reprints never rebuild from live data (openspec/specs/vencimiento-preparado/spec.md R7).
 */
import { getHojaParaImprimir } from "@/modules/etiqueta-tamanos/application/get-hoja-para-imprimir";
import { getTamanoParaImprimir } from "@/modules/etiqueta-tamanos/application/get-tamano-para-imprimir";
import { listTamanosParaImprimir } from "@/modules/etiqueta-tamanos/application/list-tamanos-para-imprimir";
import { getFondoEtiquetaParaImprimir } from "@/modules/etiqueta-tamanos/application/get-fondo-etiqueta";
import { colorFondoEtiqueta } from "@/modules/etiqueta-tamanos/domain/etiqueta-fondo";
import { celdaValida, entraEnHoja, grillaHoja } from "@/modules/etiqueta-tamanos/domain/etiqueta-hoja";
import type { Celda, HojaEtiqueta } from "@/modules/etiqueta-tamanos/domain/etiqueta-hoja";
import type { EtiquetaTamano } from "@/modules/etiqueta-tamanos/domain/etiqueta-tamano";
import { NotFoundError, ValidationError } from "@/shared/errors";
import { getEtiquetaParaImprimir } from "./get-etiqueta-para-imprimir";
import { marcarEtiquetaImpresa } from "./marcar-etiqueta-impresa";
import { armarContenidoEtiqueta, parsearContenidoEtiqueta } from "../domain/etiqueta";
import { getLogoTenant } from "@/modules/farmacia/application/get-marca-tenant";
import { logoParaPdf } from "@/shared/pdf/logo";
import { buildEtiquetaLotePdf, buildEtiquetaPdf, buildEtiquetasPdf } from "../infrastructure/etiqueta-pdf";
import type { ContenidoEtiquetaLote } from "@/modules/stock/domain/etiqueta-lote";
import type { LogoPdf } from "@/shared/pdf/logo";

export interface EtiquetaPdfResult {
  preparacionId: string;
  pdf: Buffer;
}

/** Raw query-string options from the route — untrusted, validated by `resolverColocacion`. */
export interface OpcionesEtiquetaPdf {
  tamanoId?: string;
  columna?: string;
  fila?: string;
}

export const CELDA_NO_VALIDA_MESSAGE = "La posición elegida no está en la hoja.";
export const TAMANO_NO_ENTRA_MESSAGE = "El tamaño de etiqueta no entra en la hoja.";
export const SIN_TAMANOS_MESSAGE = "No hay tamaños de etiqueta activos que entren en la hoja.";

function leerCoordenada(valor: string | undefined): number {
  if (valor === undefined || valor === "") return 1;
  if (!/^\d{1,6}$/.test(valor)) throw new ValidationError(CELDA_NO_VALIDA_MESSAGE);
  return Number(valor);
}

/** Resolves and validates size and cell against the sheet before any print marking (R7). */
export async function resolverColocacion(hoja: HojaEtiqueta, opciones: OpcionesEtiquetaPdf): Promise<{ tamano: EtiquetaTamano; celda: Celda }> {
  const celda = { columna: leerCoordenada(opciones.columna), fila: leerCoordenada(opciones.fila) };
  let tamano;
  if (opciones.tamanoId) {
    tamano = await getTamanoParaImprimir(opciones.tamanoId);
    if (!entraEnHoja(hoja, tamano)) throw new ValidationError(TAMANO_NO_ENTRA_MESSAGE);
  } else {
    tamano = (await listTamanosParaImprimir())[0];
    if (!tamano) throw new NotFoundError(SIN_TAMANOS_MESSAGE);
  }
  if (!celdaValida(grillaHoja(hoja, tamano), celda)) throw new ValidationError(CELDA_NO_VALIDA_MESSAGE);
  return { tamano, celda };
}

export function renderEtiquetaLotePdf(contenido: ContenidoEtiquetaLote, tamano: EtiquetaTamano, hoja: HojaEtiqueta, celda: Celda, logo: LogoPdf | null): Promise<Buffer> {
  return buildEtiquetaLotePdf(contenido, tamano, hoja, celda, logo);
}

export async function imprimirEtiquetaPdf(preparacionId: string, opciones: OpcionesEtiquetaPdf = {}): Promise<EtiquetaPdfResult> {
  const hoja = await getHojaParaImprimir();
  const { tamano, celda } = await resolverColocacion(hoja, opciones);

  const datos = await getEtiquetaParaImprimir(preparacionId);
  await marcarEtiquetaImpresa(datos.etiquetaId);
  const logo = logoParaPdf(await getLogoTenant());
  const fondo = await getFondoEtiquetaParaImprimir();
  const colorFondo = colorFondoEtiqueta(datos.formaFarmaceutica, fondo);
  const pdf = await buildEtiquetaPdf(
    parsearContenidoEtiqueta(datos.contenido) ?? armarContenidoEtiqueta(datos),
    tamano,
    hoja,
    celda,
    logo,
    colorFondo,
  );
  return { preparacionId, pdf };
}

export interface EtiquetaPedida extends OpcionesEtiquetaPdf {
  preparacionId: string;
}

export const SIN_ETIQUETAS_MESSAGE = "No se indicó ninguna etiqueta para imprimir.";
/** Caps hand-crafted URLs; a receta has only a handful of ítems. */
const MAX_ETIQUETAS = 50;

/** Batch-prints multiple etiquetas into one PDF (openspec/specs/hoja-etiquetas/spec.md R14), validating all before marking any as printed. */
export async function imprimirEtiquetasPdf(pedidas: readonly EtiquetaPedida[]): Promise<Buffer> {
  if (pedidas.length === 0 || pedidas.length > MAX_ETIQUETAS) throw new ValidationError(SIN_ETIQUETAS_MESSAGE);
  const hoja = await getHojaParaImprimir();
  const fondo = await getFondoEtiquetaParaImprimir();

  const etiquetas = [];
  for (const pedida of pedidas) {
    const { tamano, celda } = await resolverColocacion(hoja, pedida);
    const datos = await getEtiquetaParaImprimir(pedida.preparacionId);
    const colorFondo = colorFondoEtiqueta(datos.formaFarmaceutica, fondo);
    etiquetas.push({ datos, tamano, celda, colorFondo });
  }
  for (const { datos } of etiquetas) await marcarEtiquetaImpresa(datos.etiquetaId);

  const logo = logoParaPdf(await getLogoTenant());
  return buildEtiquetasPdf(
    etiquetas.map(({ datos, tamano, celda, colorFondo }) => ({
      contenido: parsearContenidoEtiqueta(datos.contenido) ?? armarContenidoEtiqueta(datos),
      tamano,
      celda,
      colorFondo,
    })),
    hoja,
    logo,
  );
}
