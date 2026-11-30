/**
 * Trust boundary for uploaded PDFs (openspec/specs/importacion-receta-pdf/spec.md):
 * checks `size <= maxBytes` before `arrayBuffer()` and verifies `%PDF-` magic bytes
 * (client MIME/extension are untrusted). Bytes stay in memory and are never logged.
 */
import { ValidationError } from "@/shared/errors";

export interface MensajesArchivoPdf {
  noEsArchivo: string;
  vacio: string;
  demasiadoGrande: string;
  tipoIncorrecto: string;
  sinFirmaPdf: string;
}

const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"
const SIGNATURE_WINDOW_BYTES = 1024;

function tieneFirmaPdf(bytes: Uint8Array): boolean {
  const limite = Math.min(bytes.length, SIGNATURE_WINDOW_BYTES) - PDF_SIGNATURE.length;
  for (let i = 0; i <= limite; i++) {
    if (PDF_SIGNATURE.every((b, j) => bytes[i + j] === b)) return true;
  }
  return false;
}

export async function validarArchivoPdf(archivo: unknown, maxBytes: number, mensajes: MensajesArchivoPdf): Promise<Uint8Array> {
  if (!(archivo instanceof File)) throw new ValidationError(mensajes.noEsArchivo);
  if (archivo.size === 0) throw new ValidationError(mensajes.vacio);
  if (archivo.size > maxBytes) throw new ValidationError(mensajes.demasiadoGrande);
  if (archivo.type !== "application/pdf") throw new ValidationError(mensajes.tipoIncorrecto);

  const bytes = new Uint8Array(await archivo.arrayBuffer());
  if (!tieneFirmaPdf(bytes)) throw new ValidationError(mensajes.sinFirmaPdf);
  return bytes;
}
