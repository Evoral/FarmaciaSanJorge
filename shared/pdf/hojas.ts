/**
 * A4 landscape sheet layout for printed libro recetario
 * (openspec/specs/libro-recetario-y-contralor/spec.md). Requires
 * `bufferPages: true` because "Hoja i de n" totals are only known after all pages exist.
 */
export const OPCIONES_HOJA_LIBRO: PDFKit.PDFDocumentOptions = { layout: "landscape", bufferPages: true };

export const HOJA_MARGEN = 40;
export const HOJA_ANCHO = 842;
export const HOJA_ALTO = 595;
export const HOJA_ANCHO_UTIL = HOJA_ANCHO - 2 * HOJA_MARGEN;
/** Leaves room at the bottom for the page footer. */
export const HOJA_LIMITE_INFERIOR = HOJA_ALTO - HOJA_MARGEN - 14;

const PADDING_X = 5;
const PADDING_Y = 4;
const TAMANO_TEXTO = 8;
const COLOR_BORDE = "#d4d4d8";
const COLOR_ENCABEZADO = "#f4f4f5";
const COLOR_TEXTO_SECUNDARIO = "#52525b";

export interface ColumnaTabla {
  label: string;
  width: number;
  align?: "left" | "right";
}

export type CeldaTabla = string | { texto: string; nota?: string; negrita?: boolean };

function partes(celda: CeldaTabla): { texto: string; nota?: string; negrita?: boolean } {
  return typeof celda === "string" ? { texto: celda } : celda;
}

function altoCelda(doc: PDFKit.PDFDocument, celda: CeldaTabla, ancho: number): number {
  const { texto, nota, negrita } = partes(celda);
  doc.font(negrita ? "Helvetica-Bold" : "Helvetica").fontSize(TAMANO_TEXTO);
  let alto = doc.heightOfString(texto || " ", { width: ancho });
  if (nota) {
    doc.fontSize(TAMANO_TEXTO - 1);
    alto += 1 + doc.heightOfString(nota, { width: ancho });
  }
  return alto;
}

function lineaHorizontal(doc: PDFKit.PDFDocument, y: number, ancho: number): void {
  doc.save().moveTo(HOJA_MARGEN, y).lineTo(HOJA_MARGEN + ancho, y).lineWidth(0.5).strokeColor(COLOR_BORDE).stroke().restore();
}

function dibujarEncabezado(doc: PDFKit.PDFDocument, columnas: readonly ColumnaTabla[], ancho: number): void {
  const y = doc.y;
  doc.font("Helvetica-Bold").fontSize(TAMANO_TEXTO);
  const alto = Math.max(...columnas.map((c) => doc.heightOfString(c.label, { width: c.width - 2 * PADDING_X }))) + 2 * PADDING_Y;
  doc.save().rect(HOJA_MARGEN, y, ancho, alto).fill(COLOR_ENCABEZADO).restore();
  let x = HOJA_MARGEN;
  for (const col of columnas) {
    doc.fillColor("#18181b").text(col.label, x + PADDING_X, y + PADDING_Y, { width: col.width - 2 * PADDING_X, align: col.align ?? "left" });
    x += col.width;
  }
  lineaHorizontal(doc, y + alto, ancho);
  doc.y = y + alto;
}

/** Draws wrapped table rows; `altoMinimoFila` reserves minimum row height (e.g. for signatures). */
export function dibujarTabla(
  doc: PDFKit.PDFDocument,
  columnas: readonly ColumnaTabla[],
  filas: readonly CeldaTabla[][],
  alNuevaHoja: () => void,
  altoMinimoFila = 0,
): void {
  const ancho = columnas.reduce((total, c) => total + c.width, 0);
  dibujarEncabezado(doc, columnas, ancho);

  for (const fila of filas) {
    const alto = Math.max(altoMinimoFila, Math.max(...columnas.map((col, i) => altoCelda(doc, fila[i] ?? "", col.width - 2 * PADDING_X))) + 2 * PADDING_Y);
    if (doc.y + alto > HOJA_LIMITE_INFERIOR) {
      doc.addPage();
      alNuevaHoja();
      dibujarEncabezado(doc, columnas, ancho);
    }

    const y = doc.y;
    let x = HOJA_MARGEN;
    columnas.forEach((col, i) => {
      const { texto, nota, negrita } = partes(fila[i] ?? "");
      const opciones = { width: col.width - 2 * PADDING_X, align: col.align ?? "left" } as const;
      doc.font(negrita ? "Helvetica-Bold" : "Helvetica").fontSize(TAMANO_TEXTO).fillColor("#18181b").text(texto, x + PADDING_X, y + PADDING_Y, opciones);
      if (nota) doc.fontSize(TAMANO_TEXTO - 1).fillColor(COLOR_TEXTO_SECUNDARIO).text(nota, x + PADDING_X, doc.y + 1, opciones);
      x += col.width;
    });
    lineaHorizontal(doc, y + alto, ancho);
    doc.fillColor("black");
    doc.y = y + alto;
  }
}

/** Display-only line-wrapping of stored fórmula text (stored hashed text stays untouched). */
export function formulaParaHoja(formulaTexto: string): string {
  return formulaTexto
    .split(" | ")
    .flatMap((item) => item.split(" — ").flatMap((parte) => parte.split("; ")))
    .join("\n");
}

export interface GrupoDeHojas {
  primera: number;
  ultima: number;
  etiqueta: string;
}

export const LEYENDA_ANULADO = 'Aclaración: la leyenda "SI" en la columna Anulado indica que el asiento fue anulado en la misma jornada.';

export function celdaAnulado(anulado: boolean): string {
  return anulado ? "SI" : "";
}

/** Writes `<etiqueta> — Hoja i de n` footers per group; call once after all pages exist. */
export function numerarHojas(doc: PDFKit.PDFDocument, grupos: readonly GrupoDeHojas[], leyenda?: string): void {
  for (const grupo of grupos) {
    const total = grupo.ultima - grupo.primera + 1;
    for (let pagina = grupo.primera; pagina <= grupo.ultima; pagina++) {
      doc.switchToPage(pagina);
      // Writing below the bottom margin would make pdfkit add a page: lift the margin while drawing the footer.
      const margenInferior = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      if (leyenda) {
        doc.font("Helvetica").fontSize(7).fillColor(COLOR_TEXTO_SECUNDARIO).text(leyenda, HOJA_MARGEN, HOJA_ALTO - HOJA_MARGEN, { width: HOJA_ANCHO_UTIL * 0.6, lineBreak: false });
      }
      doc
        .font("Helvetica")
        .fontSize(7)
        .fillColor(COLOR_TEXTO_SECUNDARIO)
        .text(`${grupo.etiqueta} — Hoja ${pagina - grupo.primera + 1} de ${total}`, HOJA_MARGEN, HOJA_ALTO - HOJA_MARGEN, { width: HOJA_ANCHO_UTIL, align: "right", lineBreak: false })
        .fillColor("black");
      doc.page.margins.bottom = margenInferior;
    }
  }
}
