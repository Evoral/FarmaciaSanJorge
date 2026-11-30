/**
 * Server-side PDF rendering via `pdfkit` (uses built-in standard fonts so no
 * font assets need bundling; buffers the document in memory).
 */
import PDFDocument from "pdfkit";

export type BuildPdf = (doc: PDFKit.PDFDocument) => void;

export function renderPdf(build: BuildPdf, options?: PDFKit.PDFDocumentOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // pdfkit reads `margin ?? margins`: the default `margin` only when the caller sets neither, or it would override per-side `margins`.
    const doc = new PDFDocument({ size: "A4", ...(options?.margins === undefined ? { margin: 40 } : {}), ...options });
    const chunks: Buffer[] = [];

    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    try {
      build(doc);
      doc.end();
    } catch (e) {
      reject(e);
    }
  });
}
