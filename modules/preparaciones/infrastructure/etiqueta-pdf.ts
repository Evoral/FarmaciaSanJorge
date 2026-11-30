/**
 * PDF layout for a preparación's etiqueta (openspec/specs/etiqueta-preparado/spec.md, hoja-etiquetas/spec.md R6).
 * Drawn in a fixed 100 × 42 mm design space (or compact layouts in `etiqueta-pdf-compacta.ts`) and stretched to
 * the chosen cell while compensating glyphs/icons/logo to preserve proportions.
 * Every text uses `lineBreak: false` at explicit coordinates so a single label never wraps or splits across pages.
 */
import { renderPdf } from "@/shared/pdf/pdf-document";
import type { LogoPdf } from "@/shared/pdf/logo";
import { posicionCelda } from "@/modules/etiqueta-tamanos/domain/etiqueta-hoja";
import type { Celda, HojaEtiqueta } from "@/modules/etiqueta-tamanos/domain/etiqueta-hoja";
import type { TamanoEtiqueta } from "@/modules/etiqueta-tamanos/domain/etiqueta-tamano";
import type { ContenidoEtiqueta } from "../domain/etiqueta";
import type { ContenidoEtiquetaLote } from "@/modules/stock/domain/etiqueta-lote";
import {
  ALTURA_MAYUSCULA,
  INTERLINEA_RP,
  NEGRO,
  PT_POR_MM,
  ROJO,
  VERDE,
  anchoDe,
  compX,
  dibujarFormula,
  dibujarRecuadro,
  distribuirColumnasRp as distribuirEnArea,
  enCelda,
  envolver,
  iconoTelefono,
  iconoWhatsapp,
  linea,
  lineaPrioritaria,
  regla,
  tamanoQueEntra,
  texto,
  variantesMedico,
} from "./etiqueta-pdf-trazos";
import type { AreaRp, ColocacionEtiqueta, DistribucionRp, Doc, Tramo } from "./etiqueta-pdf-trazos";
import { disposicionCompacta } from "./etiqueta-pdf-compacta";

export { tamanoFuenteRp } from "./etiqueta-pdf-trazos";
export type { ColocacionEtiqueta, DistribucionRp } from "./etiqueta-pdf-trazos";

const DW = 100 * PT_POR_MM;
const DH = 42 * PT_POR_MM;

const BORDE = 3;
const BANDA_Y = 40.4;
const BANDA_DIV_X = 116.3;
const PANEL_DIV_X = 141.9;
const PIE_Y = 102.2;
const DERECHA = DW - BORDE - 4;
const REGLA_MARGEN = BORDE + 11.1;

const TAMANO_MINIMO_PRIORITARIO = 5;

const LOGO_ANCHO_MAX = 89.9;
const LOGO_ALTO_MAX = 30.2;

type DatosBanda = Pick<ContenidoEtiqueta, "directorTecnico" | "domicilio" | "telefonoFijo" | "celular">;

function dibujarBanda(doc: Doc, c: DatosBanda, logo: LogoPdf | null): void {
  if (logo) {
    // Compensate width for axis stretch so the logo keeps its proportion and stays centered.
    const k = compX(doc);
    const alto = Math.min(LOGO_ANCHO_MAX / (logo.proporcion * k), LOGO_ALTO_MAX);
    const ancho = alto * logo.proporcion * k;
    const anchoSinCompensar = Math.min(LOGO_ANCHO_MAX / logo.proporcion, LOGO_ALTO_MAX) * logo.proporcion;
    const x = 20.5 + Math.max(0, (anchoSinCompensar - ancho) / 2);
    doc.image(logo.imagen, x, (BORDE + BANDA_Y - alto) / 2, { width: ancho, height: alto });
  }

  const x = 124;
  const ancho = DERECHA - x;

  const dt: Tramo[] = c.directorTecnico
    ? [
        { texto: "Director Técnico ", fuente: "Helvetica" },
        { texto: c.directorTecnico.nombre, fuente: "Helvetica-Bold", escala: 1.34 },
        { texto: ` - MAT. ${c.directorTecnico.matricula}`, fuente: "Helvetica", escala: 1.1 },
      ]
    : [{ texto: "Director Técnico ________________  MAT. ______", fuente: "Helvetica" }];
  linea(doc, dt, x, 11.2, tamanoQueEntra(doc, dt, 5.3, ancho), NEGRO);

  if (c.domicilio) texto(doc, c.domicilio, x, 17.8, 5.3, ancho);

  const xTelefono = 129.4;
  const tamanoIcono = 4.8;
  const iconoY = (textoY: number) => textoY + (5.3 * ALTURA_MAYUSCULA) / 2 - tamanoIcono / 2;
  if (c.telefonoFijo) {
    iconoTelefono(doc, 123.2, iconoY(25.4), tamanoIcono);
    texto(doc, `Teléfono fijo  ${c.telefonoFijo}`, xTelefono, 25.4, 5.3, DERECHA - xTelefono);
  }
  if (c.celular) {
    iconoWhatsapp(doc, 123.2, iconoY(32.2), tamanoIcono);
    texto(doc, `Celular  ${c.celular}`, xTelefono, 32.2, 5.3, DERECHA - xTelefono);
  }
}

export const AREA_RP: AreaRp = { x: BORDE + 5, derecha: PANEL_DIV_X - 2, arriba: 49.5, abajo: PIE_Y - 2 };

export function distribuirColumnasRp(anchosBase: readonly number[], filas: number): DistribucionRp {
  return distribuirEnArea(anchosBase, filas, AREA_RP);
}

function dibujarRp(doc: Doc, c: ContenidoEtiqueta): void {
  linea(doc, [{ texto: "Rp/", fuente: "Helvetica" }], 13.5, 43.7, 6.5, NEGRO);
  dibujarFormula(doc, c.rp, AREA_RP);
}

const NUMERO_Y = 57.9;
const TAMANO_NUMERO = 33;
const TAMANO_FORMA = 7.8;
const PASO_FORMA = 8.2;

export function bloqueFormaY(lineas: number): { primeraY: number; paso: number } {
  const centro = NUMERO_Y + (TAMANO_NUMERO * ALTURA_MAYUSCULA) / 2;
  const alto = (Math.max(lineas, 1) - 1) * PASO_FORMA + TAMANO_FORMA * ALTURA_MAYUSCULA;
  return { primeraY: centro - alto / 2, paso: PASO_FORMA };
}

function dibujarPanel(doc: Doc, c: ContenidoEtiqueta): void {
  const xIzquierda = 145.2;
  const xDerecha = 232.6;

  if (c.paciente) texto(doc, `Paciente:${c.paciente}`, xIzquierda, 45, 6.5, xDerecha - 3 - xIzquierda);
  texto(doc, `N° ${c.recetaNumero}`, xDerecha, 44.7, 6.5, DERECHA - xDerecha);
  if (c.dosis) {
    const { lineas, tamano } = envolver(doc, `Dosis: ${c.dosis}`, 6.5, DERECHA - xDerecha, 4);
    lineas.forEach((l, i) => linea(doc, [{ texto: l, fuente: "Helvetica" }], xDerecha, 53.3 + i * tamano * 1.15, tamano, NEGRO));
  }

  const numero: Tramo[] = [{ texto: c.cantidadTotal ?? String(c.cantidad), fuente: "Helvetica" }];
  const finNumero = 189;
  const tamanoNumero = tamanoQueEntra(doc, numero, TAMANO_NUMERO, finNumero - (PANEL_DIV_X + 3));
  linea(doc, numero, finNumero - anchoDe(doc, numero, tamanoNumero), NUMERO_Y + (TAMANO_NUMERO - tamanoNumero) * ALTURA_MAYUSCULA * 0.5, tamanoNumero, VERDE);

  // Block-centered on the quantity's height so a lone "Solución" sits beside the number, not above it.
  const centroForma = 210.2;
  const anchoForma = 2 * (xDerecha - 3 - centroForma);
  const lineasForma = [c.forma, c.via, c.fraccionDosis].filter((l): l is string => Boolean(l));
  const { primeraY, paso } = bloqueFormaY(lineasForma.length);
  lineasForma.forEach((l, i) => texto(doc, l, centroForma, primeraY + i * paso, TAMANO_FORMA, anchoForma, NEGRO, true));

  texto(doc, c.vence, xIzquierda, 93, 6.4, 45);
  texto(doc, c.conservacion, 223.8, 94, 5, 2 * (DERECHA - 223.8), ROJO, true);
}

function dibujarPie(doc: Doc, c: ContenidoEtiqueta): void {
  lineaPrioritaria(doc, variantesMedico(c.medico), DW / 2, 105.5, 6.4, TAMANO_MINIMO_PRIORITARIO, DW - 2 * (BORDE + 14), NEGRO, true);
}

interface Diseno {
  ancho: number;
  alto: number;
}

const DISENO_CLASICO: Diseno = { ancho: DW, alto: DH };

/** Maps the design space into cell `(columna, fila)` on `hoja` (openspec/specs/hoja-etiquetas/spec.md R4/R6). */
export function colocarEtiqueta(tamano: TamanoEtiqueta, hoja: HojaEtiqueta, celda: Celda, diseno: Diseno = DISENO_CLASICO): ColocacionEtiqueta {
  const { xMm, yMm } = posicionCelda(hoja, tamano, celda);
  return { x: xMm * PT_POR_MM, y: yMm * PT_POR_MM, escalaX: (tamano.anchoMm * PT_POR_MM) / diseno.ancho, escalaY: (tamano.altoMm * PT_POR_MM) / diseno.alto };
}

function dibujarMarco(doc: Doc, colorFondo?: string | null): void {
  dibujarRecuadro(doc, DW, DH, BORDE, 12, colorFondo);
  regla(doc, BANDA_DIV_X, 8.6, BANDA_DIV_X, 37.8, 1);
  regla(doc, REGLA_MARGEN, BANDA_Y, DW - REGLA_MARGEN, BANDA_Y, 1.6);
  regla(doc, PANEL_DIV_X, 43.4, PANEL_DIV_X, 99.6, 1.2);
  regla(doc, REGLA_MARGEN, PIE_Y, DW - REGLA_MARGEN, PIE_Y, 1.6);
}

function dibujarEtiqueta(doc: Doc, contenido: ContenidoEtiqueta, tamano: TamanoEtiqueta, hoja: HojaEtiqueta, celda: Celda, logo: LogoPdf | null, colorFondo?: string | null): void {
  const compacta = disposicionCompacta(tamano);
  if (compacta) {
    enCelda(doc, colocarEtiqueta(tamano, hoja, celda, compacta), () => compacta.dibujar(doc, contenido, logo, colorFondo));
    return;
  }
  enCelda(doc, colocarEtiqueta(tamano, hoja, celda), () => {
    dibujarMarco(doc, colorFondo);
    dibujarBanda(doc, contenido, logo);
    dibujarRp(doc, contenido);
    dibujarPanel(doc, contenido);
    dibujarPie(doc, contenido);
  });
}

export function buildEtiquetaPdf(
  contenido: ContenidoEtiqueta,
  tamano: TamanoEtiqueta,
  hoja: HojaEtiqueta,
  celda: Celda = { columna: 1, fila: 1 },
  logo: LogoPdf | null = null,
  colorFondo?: string | null,
): Promise<Buffer> {
  return buildEtiquetasPdf([{ contenido, tamano, celda, colorFondo }], hoja, logo);
}

export interface EtiquetaEnHoja {
  contenido: ContenidoEtiqueta;
  tamano: TamanoEtiqueta;
  celda: Celda;
  colorFondo?: string | null;
}

interface Rectangulo {
  x: number;
  y: number;
  ancho: number;
  alto: number;
}

function rectanguloDe({ tamano, celda }: EtiquetaEnHoja, hoja: HojaEtiqueta): Rectangulo {
  const { xMm, yMm } = posicionCelda(hoja, tamano, celda);
  return { x: xMm, y: yMm, ancho: tamano.anchoMm, alto: tamano.altoMm };
}

function seSuperponen(a: Rectangulo, b: Rectangulo): boolean {
  return a.x < b.x + b.ancho && b.x < a.x + a.ancho && a.y < b.y + b.alto && b.y < a.y + a.alto;
}

/** Draws multiple etiquetas onto the sheet, starting a new page only when an etiqueta would overlap one already placed (openspec/specs/hoja-etiquetas/spec.md R14). */
export function buildEtiquetasPdf(etiquetas: readonly EtiquetaEnHoja[], hoja: HojaEtiqueta, logo: LogoPdf | null = null): Promise<Buffer> {
  const pagina: [number, number] = [hoja.anchoMm * PT_POR_MM, hoja.altoMm * PT_POR_MM];
  return renderPdf(
    (doc) => {
      let ocupados: Rectangulo[] = [];
      for (const etiqueta of etiquetas) {
        const rectangulo = rectanguloDe(etiqueta, hoja);
        if (ocupados.some((otro) => seSuperponen(otro, rectangulo))) {
          doc.addPage({ size: pagina, margin: 0 });
          ocupados = [];
        }
        ocupados.push(rectangulo);
        dibujarEtiqueta(doc, etiqueta.contenido, etiqueta.tamano, hoja, etiqueta.celda, logo, etiqueta.colorFondo);
      }
    },
    { size: pagina, margin: 0 },
  );
}

function dibujarNombreLote(doc: Doc, nombre: string): void {
  linea(doc, [{ texto: "Rp/", fuente: "Helvetica" }], 13.5, 43.7, 6.5, NEGRO);
  const x = 21.4;
  const ancho = PANEL_DIV_X - 2.5 - x;
  const arriba = 50;
  const abajo = PIE_Y - 3.6;
  const { lineas, tamano } = envolver(doc, nombre, 16, ancho, 2);
  const primeraY = arriba + (abajo - arriba - lineas.length * tamano * INTERLINEA_RP) / 2;
  lineas.forEach((l, i) => texto(doc, l, x + ancho / 2, primeraY + i * tamano * INTERLINEA_RP, tamano, ancho, NEGRO, true));
}

function dibujarPanelLote(doc: Doc, c: ContenidoEtiquetaLote): void {
  const centro = (PANEL_DIV_X + DERECHA) / 2;
  const ancho = DERECHA - PANEL_DIV_X - 6;
  texto(doc, `Lote: ${c.lote}`, centro, 47.5, 7.8, ancho, NEGRO, true);
  if (c.origen) texto(doc, `Origen: ${c.origen}`, centro, 56.5, 6, ancho, NEGRO, true);
  texto(doc, `Elab: ${c.elaborado}`, centro, 64.5, 7.8, ancho, NEGRO, true);
  texto(doc, `Vence: ${c.vence}`, centro, 73.5, 7.8, ancho, NEGRO, true);
  if (c.aspecto) texto(doc, `Aspecto: ${c.aspecto}`, centro, 84, 6, ancho, NEGRO, true);
  texto(doc, c.conservacion, centro, 93.5, 5, ancho, ROJO, true);
}

export function buildEtiquetaLotePdf(
  contenido: ContenidoEtiquetaLote,
  tamano: TamanoEtiqueta,
  hoja: HojaEtiqueta,
  celda: Celda = { columna: 1, fila: 1 },
  logo: LogoPdf | null = null,
): Promise<Buffer> {
  const pagina: [number, number] = [hoja.anchoMm * PT_POR_MM, hoja.altoMm * PT_POR_MM];
  const colocacion = colocarEtiqueta(tamano, hoja, celda);
  return renderPdf(
    (doc) =>
      enCelda(doc, colocacion, () => {
        dibujarMarco(doc);
        dibujarBanda(doc, contenido, logo);
        dibujarNombreLote(doc, contenido.nombre);
        dibujarPanelLote(doc, contenido);
      }),
    { size: pagina, margin: 0 },
  );
}
