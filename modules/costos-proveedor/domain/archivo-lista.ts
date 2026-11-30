/**
 * Trust boundary for uploaded supplier price lists (openspec/specs/costos-proveedor/spec.md R14, R15).
 * Checks size before `arrayBuffer()` to avoid buffering oversized bodies; name/MIME are client-controlled
 * (extension is an accepted fallback for empty browser MIME), so the magic-byte signature decides the format.
 */
import { ValidationError } from "@/shared/errors";
import { MULTIPART_MARGIN_BYTES } from "@/modules/recetas/domain/archivo-receta-pdf";

export type FormatoLista = "XLS" | "XLSX";

/** `next.config.ts` Server Actions `bodySizeLimit` must cover `LISTA_BODY_SIZE_LIMIT_BYTES` (asserted in tests/unit/archivo-receta-pdf.test.ts). */
export const MAX_LISTA_BYTES = 4 * 1024 * 1024;

export const LISTA_BODY_SIZE_LIMIT_BYTES = MAX_LISTA_BYTES + MULTIPART_MARGIN_BYTES;

/** R15: data rows per sheet, including presentation rows. */
export const MAX_FILAS_LISTA = 5000;

/** R13: confirmation travels in one Server Action body, capped by `bodySizeLimit`. */
export const MAX_CONFIRMACION_BYTES = LISTA_BODY_SIZE_LIMIT_BYTES - MULTIPART_MARGIN_BYTES;

export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const XLS_MIME = "application/vnd.ms-excel";

export const MENSAJES_ARCHIVO_LISTA = {
  noEsArchivo: "Adjuntá la lista de precios del proveedor (.xls o .xlsx).",
  vacio: "El archivo está vacío.",
  demasiadoGrande: `El archivo supera el máximo de ${MAX_LISTA_BYTES / (1024 * 1024)} MB.`,
  tipoIncorrecto: "El archivo debe ser una planilla de Excel (.xls o .xlsx).",
  sinFirma: "El archivo no es una planilla de Excel válida (.xls o .xlsx).",
} as const;

const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04]; // "PK\x03\x04"
const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]; // OLE2 compound file (BIFF8 .xls)

function empiezaCon(bytes: Uint8Array, firma: readonly number[]): boolean {
  return bytes.length >= firma.length && firma.every((b, i) => bytes[i] === b);
}

export interface ArchivoListaValidado {
  bytes: Uint8Array;
  formato: FormatoLista;
}

export async function validarArchivoLista(archivo: unknown): Promise<ArchivoListaValidado> {
  if (!(archivo instanceof File)) throw new ValidationError(MENSAJES_ARCHIVO_LISTA.noEsArchivo);
  if (archivo.size === 0) throw new ValidationError(MENSAJES_ARCHIVO_LISTA.vacio);
  if (archivo.size > MAX_LISTA_BYTES) throw new ValidationError(MENSAJES_ARCHIVO_LISTA.demasiadoGrande);

  const nombre = archivo.name.trim().toLowerCase();
  const declaraXlsx = nombre.endsWith(".xlsx") || archivo.type === XLSX_MIME;
  const declaraXls = nombre.endsWith(".xls") || archivo.type === XLS_MIME;
  if (!declaraXlsx && !declaraXls) throw new ValidationError(MENSAJES_ARCHIVO_LISTA.tipoIncorrecto);

  const bytes = new Uint8Array(await archivo.arrayBuffer());
  if (empiezaCon(bytes, OLE_SIGNATURE)) return { bytes, formato: "XLS" };
  if (empiezaCon(bytes, ZIP_SIGNATURE)) return { bytes, formato: "XLSX" };
  throw new ValidationError(MENSAJES_ARCHIVO_LISTA.sinFirma);
}
