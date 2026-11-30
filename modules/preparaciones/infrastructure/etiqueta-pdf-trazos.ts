/**
 * Shared PDF drawing primitives for etiqueta layouts; `enCelda` sets horizontal stretch compensation
 * so glyphs, icons, and logos keep their proportions.
 */
import { columnasRp } from "../domain/etiqueta";

export const PT_POR_MM = 72 / 25.4;

export const VERDE = "#1cb78c";
export const VERDE_TELEFONO = "#3eb548";
export const VERDE_WHATSAPP = "#1ca94a";
export const ROJO = "#ee1d25";
export const NEGRO = "#000000";
export const BLANCO = "#ffffff";

/** Condenses Helvetica to match Arial Narrow's width. */
const ANGOSTO = 0.82;

/** Helvetica cap height / ascender (AFM 718): pdfkit positions text by cap top (`baseline = y + 0.718 * size`). */
export const ALTURA_MAYUSCULA = 0.718;

export type Doc = PDFKit.PDFDocument;
export type Fuente = "Helvetica" | "Helvetica-Bold";

export interface Tramo {
  texto: string;
  fuente: Fuente;
  escala?: number;
}

/** Per-document `escalaY / escalaX` compensation while inside `enCelda` so glyphs/icons/logo keep paper proportions. */
const compensacionX = new WeakMap<Doc, number>();

export function compX(doc: Doc): number {
  return compensacionX.get(doc) ?? 1;
}

export interface ColocacionEtiqueta {
  x: number;
  y: number;
  escalaX: number;
  escalaY: number;
}

export function enCelda(doc: Doc, colocacion: ColocacionEtiqueta, dibujar: () => void): void {
  doc.save();
  doc.translate(colocacion.x, colocacion.y).scale(colocacion.escalaX, colocacion.escalaY);
  compensacionX.set(doc, colocacion.escalaY / colocacion.escalaX);
  try {
    dibujar();
  } finally {
    compensacionX.delete(doc);
    doc.restore();
  }
}

function angosto(doc: Doc): number {
  return ANGOSTO * compX(doc);
}

export function anchoDe(doc: Doc, tramos: readonly Tramo[], tamano: number): number {
  return tramos.reduce((total, t) => total + doc.font(t.fuente).fontSize(tamano * (t.escala ?? 1)).widthOfString(t.texto) * angosto(doc), 0);
}

export function tamanoQueEntra(doc: Doc, tramos: readonly Tramo[], tamano: number, ancho: number): number {
  const medida = anchoDe(doc, tramos, tamano);
  return medida > ancho ? (tamano * ancho) / medida : tamano;
}

export function linea(doc: Doc, tramos: readonly Tramo[], x: number, y: number, tamano: number, color: string): void {
  const base = y + tamano * ALTURA_MAYUSCULA;
  let cursor = x;
  for (const t of tramos) {
    const tam = tamano * (t.escala ?? 1);
    doc.save();
    doc.translate(cursor, base - tam * ALTURA_MAYUSCULA).scale(angosto(doc), 1);
    doc.font(t.fuente).fontSize(tam).fillColor(color).text(t.texto, 0, 0, { lineBreak: false });
    doc.restore();
    cursor += doc.font(t.fuente).fontSize(tam).widthOfString(t.texto) * angosto(doc);
  }
}

export function texto(doc: Doc, valor: string, x: number, y: number, tamano: number, ancho: number, color = NEGRO, centro = false, fuente: Fuente = "Helvetica"): void {
  lineaQueEntra(doc, [{ texto: valor, fuente }], x, y, tamano, ancho, color, centro);
}

export function lineaQueEntra(doc: Doc, tramos: readonly Tramo[], x: number, y: number, tamano: number, ancho: number, color = NEGRO, centro = false): void {
  const tam = tamanoQueEntra(doc, tramos, tamano, ancho);
  linea(doc, tramos, centro ? x - anchoDe(doc, tramos, tam) / 2 : x, y, tam, color);
}

/** Draws the most complete variant that fits at `>= minimo`, or the shortest variant shrunk to fit. */
export function lineaPrioritaria(
  doc: Doc,
  variantes: readonly (readonly Tramo[])[],
  x: number,
  y: number,
  tamano: number,
  minimo: number,
  ancho: number,
  color = NEGRO,
  centro = false,
): void {
  const elegida = variantes.find((v) => tamanoQueEntra(doc, v, tamano, ancho) >= minimo) ?? variantes[variantes.length - 1];
  if (elegida) lineaQueEntra(doc, elegida, x, y, tamano, ancho, color, centro);
}

export function variantesMedico(medico: string): Tramo[][] {
  const sinRotulo = medico.replace(/^Médico:\s*/, "").trim();
  const nombre = sinRotulo.split(/\s+-\s+MAT:/)[0]!.trim();
  return [...new Set([medico.trim(), sinRotulo, nombre])].filter(Boolean).map((t) => [{ texto: t, fuente: "Helvetica" as const }]);
}

/** Vertical rules are thinned by `compX` so horizontal and vertical rules have equal thickness on paper. */
export function regla(doc: Doc, x1: number, y1: number, x2: number, y2: number, grosor: number): void {
  doc
    .moveTo(x1, y1)
    .lineTo(x2, y2)
    .lineWidth(x1 === x2 ? grosor * compX(doc) : grosor)
    .strokeColor(NEGRO)
    .stroke();
}

export function rectanguloRedondeado(doc: Doc, x: number, y: number, ancho: number, alto: number, radio: number): Doc {
  const rx = radio * compX(doc);
  const ry = radio;
  const k = 0.5523; // cubic Bézier approximation of a quarter ellipse
  return doc
    .moveTo(x + rx, y)
    .lineTo(x + ancho - rx, y)
    .bezierCurveTo(x + ancho - rx + rx * k, y, x + ancho, y + ry - ry * k, x + ancho, y + ry)
    .lineTo(x + ancho, y + alto - ry)
    .bezierCurveTo(x + ancho, y + alto - ry + ry * k, x + ancho - rx + rx * k, y + alto, x + ancho - rx, y + alto)
    .lineTo(x + rx, y + alto)
    .bezierCurveTo(x + rx - rx * k, y + alto, x, y + alto - ry + ry * k, x, y + alto - ry)
    .lineTo(x, y + ry)
    .bezierCurveTo(x, y + ry - ry * k, x + rx - rx * k, y, x + rx, y)
    .closePath();
}

export function dibujarRecuadro(doc: Doc, ancho: number, alto: number, borde: number, radio: number, colorFondo?: string | null): void {
  if (colorFondo) {
    doc.save();
    // Same rounded shape as the marco: a plain rect shows past its corners and outer edge.
    rectanguloRedondeado(doc, borde, borde, ancho - 2 * borde, alto - 2 * borde, radio).fillColor(colorFondo).fill();
    doc.restore();
  }
  rectanguloRedondeado(doc, borde, borde, ancho - 2 * borde, alto - 2 * borde, radio).lineWidth(1.1).strokeColor(NEGRO).stroke();
}

export function iconoTelefono(doc: Doc, x: number, y: number, t: number): void {
  doc.save().translate(x, y).scale((t / 10) * compX(doc), t / 10);
  doc.path("M0.3 3.2 C0.3 1.2 2.6 0.4 5 0.4 C7.4 0.4 9.7 1.2 9.7 3.2 L9.7 4 L7.2 4 L7.2 3 C6.5 2.6 3.5 2.6 2.8 3 L2.8 4 L0.3 4 Z").fill(VERDE_TELEFONO);
  doc.path("M3.2 3.6 L6.8 3.6 L9.2 8.2 C9.3 9.2 8.8 9.6 8 9.6 L2 9.6 C1.2 9.6 0.7 9.2 0.8 8.2 Z").fill(VERDE_TELEFONO);
  doc.circle(5, 6.6, 1.6).fill(BLANCO);
  doc.circle(5, 6.6, 0.6).fill(VERDE_TELEFONO);
  doc.restore();
}

export function iconoWhatsapp(doc: Doc, x: number, y: number, t: number): void {
  doc.save().translate(x, y).scale((t / 10) * compX(doc), t / 10);
  doc.circle(5.2, 4.8, 4.6).fill(VERDE_WHATSAPP);
  doc.path("M0.6 9.8 L1.6 6.4 L3.6 8.6 Z").fill(VERDE_WHATSAPP);
  doc.save().translate(2.6, 2.2).scale(5.2 / 24);
  doc
    .path(
      "M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z",
    )
    .fill(BLANCO);
  doc.restore();
  doc.restore();
}

export function envolver(doc: Doc, valor: string, tamano: number, ancho: number, maxLineas: number): { lineas: string[]; tamano: number } {
  const palabras = valor.split(" ");
  for (let tam = tamano; ; tam -= 0.25) {
    const medir = (s: string) => anchoDe(doc, [{ texto: s, fuente: "Helvetica" }], tam);
    const lineas: string[] = [];
    let actual = "";
    let entra = true;
    for (const palabra of palabras) {
      if (medir(palabra) > ancho) entra = false;
      const prueba = actual ? `${actual} ${palabra}` : palabra;
      if (medir(prueba) <= ancho || !actual) actual = prueba;
      else {
        lineas.push(actual);
        actual = palabra;
      }
    }
    if (actual) lineas.push(actual);
    if ((entra && lineas.length <= maxLineas) || tam <= 3) return { lineas: lineas.slice(0, maxLineas), tamano: tam };
  }
}

const SEPARACION_COLUMNAS_RP = 4;

export const INTERLINEA_RP = 1.08;

export function tamanoFuenteRp(lineas: number): number {
  const tabla = [16, 12.5, 10, 8.5, 7.5, 6.9, 6.4, 5.8];
  return lineas <= tabla.length ? tabla[Math.max(lineas, 1) - 1]! : Math.max(3.5, 42 / (lineas * 1.2));
}

export interface AreaRp {
  x: number;
  derecha: number;
  arriba: number;
  abajo: number;
}

/** Minimum horizontal glyph condensation for Rp/ (R12) before shrinking font size when width is the bottleneck. */
export const CONDENSACION_MINIMA_RP = 0.85;

export interface DistribucionRp {
  tamano: number;
  xs: number[];
  primeraY: number;
  condensacion: number;
}

/**
 * Lays out Rp/ columns in `area`, condensing width (down to `CONDENSACION_MINIMA_RP`) before shrinking height,
 * and centering the block.
 */
export function distribuirColumnasRp(anchosBase: readonly number[], filas: number, area: AreaRp): DistribucionRp {
  const { x, derecha, arriba, abajo } = area;
  const base = tamanoFuenteRp(filas);
  const disponible = derecha - x - SEPARACION_COLUMNAS_RP * (anchosBase.length - 1);
  const total = anchosBase.reduce((suma, a) => suma + a, 0);
  const topeAlto = (abajo - arriba) / (filas * INTERLINEA_RP);
  const objetivo = Math.min(base, topeAlto);
  const condensacion = total > 0 ? Math.min(1, Math.max(CONDENSACION_MINIMA_RP, (disponible * base) / (total * objetivo))) : 1;
  const totalCondensado = total * condensacion;
  let tamano = totalCondensado > disponible ? (base * disponible) / totalCondensado : base;
  if (tamano > topeAlto) tamano = topeAlto;
  const escala = (tamano / base) * condensacion;
  const hueco = Math.max(0, disponible - total * escala) / (anchosBase.length + 1);
  const xs: number[] = [];
  let colX = x + hueco;
  for (const ancho of anchosBase) {
    xs.push(colX);
    colX += ancho * escala + hueco + SEPARACION_COLUMNAS_RP;
  }
  return { tamano, xs, primeraY: arriba + (abajo - arriba - tamano * INTERLINEA_RP * filas) / 2, condensacion };
}

export function dibujarFormula(doc: Doc, rp: readonly string[], area: AreaRp): void {
  const columnas = columnasRp(rp);
  if (columnas.length === 0) return;
  const filas = Math.max(...columnas.map((col) => col.length));
  const fuente: Fuente = rp.length <= 2 ? "Helvetica-Bold" : "Helvetica";
  const base = tamanoFuenteRp(filas);
  const anchos = columnas.map((col) => Math.max(...col.map((l) => anchoDe(doc, [{ texto: l, fuente }], base))));
  const { tamano, xs, primeraY, condensacion } = distribuirColumnasRp(anchos, filas, area);
  const previa = compensacionX.get(doc);
  compensacionX.set(doc, (previa ?? 1) * condensacion);
  try {
    columnas.forEach((col, i) => {
      col.forEach((l, fila) => linea(doc, [{ texto: l, fuente }], xs[i]!, primeraY + fila * tamano * INTERLINEA_RP, tamano, NEGRO));
    });
  } finally {
    if (previa === undefined) compensacionX.delete(doc);
    else compensacionX.set(doc, previa);
  }
}
