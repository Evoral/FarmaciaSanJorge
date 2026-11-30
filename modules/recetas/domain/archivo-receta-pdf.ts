/**
 * Trust boundary for uploaded receta PDFs (openspec/specs/importacion-receta-pdf/spec.md).
 * Mandatory check order: File -> size 0 -> size > MAX_PDF_BYTES (before arrayBuffer()) -> MIME -> %PDF- signature.
 * Bytes stay in memory only and are never logged (patient data).
 */
import { validarArchivoPdf } from "@/shared/pdf/validar-archivo-pdf";

export const MAX_PDF_BYTES = 1024 * 1024;

/** Multipart framing margin on top of `MAX_PDF_BYTES` so max-size files pass Next's body limit. */
export const MULTIPART_MARGIN_BYTES = 32 * 1024;

/** `next.config.ts` `experimental.serverActions.bodySizeLimit` must be at least this (checked by unit tests). */
export const SERVER_ACTIONS_BODY_SIZE_LIMIT_BYTES = MAX_PDF_BYTES + MULTIPART_MARGIN_BYTES;

/** A receta is one page; cap pages to avoid unbounded extraction. */
export const MAX_PDF_PAGINAS = 5;

export const MENSAJES_ARCHIVO_PDF = {
  noEsArchivo: "Adjuntá el PDF de la receta.",
  vacio: "El archivo está vacío.",
  demasiadoGrande: `El archivo supera el máximo de ${MAX_PDF_BYTES / (1024 * 1024)} MB.`,
  tipoIncorrecto: "El archivo debe ser un PDF.",
  sinFirmaPdf: "El archivo no es un PDF válido.",
  protegido: "PDF protegido: pide contraseña para abrirlo. Solo se pueden importar recetas que se abran sin contraseña.",
  ilegible: "No se pudo leer el PDF.",
  demasiadasPaginas: `El PDF tiene más de ${MAX_PDF_PAGINAS} páginas; no parece una receta.`,
} as const;

export async function validarArchivoRecetaPdf(archivo: unknown): Promise<Uint8Array> {
  return validarArchivoPdf(archivo, MAX_PDF_BYTES, MENSAJES_ARCHIVO_PDF);
}
