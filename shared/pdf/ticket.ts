/**
 * 80 mm thermal receipt geometry (POS80): black-only, two-pass layout
 * to measure unbounded roll height.
 */
import { renderPdf } from "./pdf-document";

const PUNTOS_POR_MM = 72 / 25.4;
export const mm = (valor: number) => valor * PUNTOS_POR_MM;

export const ANCHO_PAGINA = mm(80);
export const MARGEN = mm(4);
/** Left: 4 mm printed fine; 1 mm extra for safety. */
export const MARGEN_IZQUIERDO = mm(5);
/** Right: the lab's printer clipped past ~66 mm from the left edge, so content ends at 64 mm. */
const MARGEN_DERECHO = mm(16);
export const ANCHO_CONTENIDO = ANCHO_PAGINA - MARGEN_IZQUIERDO - MARGEN_DERECHO;
/** Measuring page: far taller than any ticket (PDF pages max out at 200 in). */
const ALTO_MEDICION = mm(2000);
/** Slack under the last line so pdfkit never wraps it onto a second page. */
const HOLGURA = 4;

export function separador(doc: PDFKit.PDFDocument, y: number): number {
  doc
    .moveTo(MARGEN_IZQUIERDO, y)
    .lineTo(MARGEN_IZQUIERDO + ANCHO_CONTENIDO, y)
    .lineWidth(0.75)
    .strokeColor("black")
    .stroke();
  return y + 6;
}

function opciones(alto: number): PDFKit.PDFDocumentOptions {
  return { size: [ANCHO_PAGINA, alto], margins: { top: MARGEN, bottom: MARGEN, left: MARGEN_IZQUIERDO, right: MARGEN_DERECHO } };
}

export async function renderTicketPdf(dibujar: (doc: PDFKit.PDFDocument) => number): Promise<Buffer> {
  let fin = 0;
  await renderPdf((doc) => {
    fin = dibujar(doc);
  }, opciones(ALTO_MEDICION));
  return renderPdf((doc) => {
    dibujar(doc);
  }, opciones(fin + MARGEN + HOLGURA));
}
