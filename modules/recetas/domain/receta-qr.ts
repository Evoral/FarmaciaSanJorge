/**
 * Pure QR/link rules for RCTA receta import (openspec/specs/importacion-receta-qr/spec.md).
 * Scanned text is never a fetch target: only the 64-hex hash is extracted against a constant endpoint,
 * and URLs on foreign hosts are rejected outright.
 */
import type { AdvertenciaParser, BorradorReceta } from "./receta-pdf-parser";

export type CodigoErrorQr = "QR_INVALIDO" | "RCTA_NO_DISPONIBLE" | "FORMATO_INESPERADO";

export const MENSAJES_LECTURA_QR: Readonly<Record<CodigoErrorQr, string>> = {
  QR_INVALIDO: "QR no válido o receta no encontrada",
  RCTA_NO_DISPONIBLE: "No se pudo consultar RCTA, importá el PDF",
  FORMATO_INESPERADO: "RCTA devolvió la receta en un formato inesperado. Importá el PDF.",
};

export const MENSAJES_LECTURA_PDF: Readonly<Record<CodigoErrorQr | "SIN_LINK", string>> = {
  SIN_LINK: "El PDF no trae el link de verificación de RCTA (\"Ver Link\") ni un QR de MisRx legible: no se puede importar. Cargá la receta a mano.",
  QR_INVALIDO: "RCTA no encontró la receta de este PDF. Cargala a mano.",
  RCTA_NO_DISPONIBLE: "No se pudo consultar RCTA. Probá de nuevo en unos minutos o cargá la receta a mano.",
  FORMATO_INESPERADO: "RCTA devolvió la receta en un formato inesperado. Cargala a mano.",
};

export type ResultadoLecturaQr =
  | { ok: true; borrador: BorradorReceta; advertencias: AdvertenciaParser[] }
  | { ok: false; codigo: CodigoErrorQr; mensaje: string };

const HOST_EMISOR = "verumrp.com.ar";
const RE_HASH = /(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/gi;
/** Requires `://` so garbled scanner punctuation falls back to hash scan (harmless: only hash is fetched). */
const RE_ESQUEMA_URL = /^[a-z][a-z0-9+.-]*:\/\//i;

function esHostDelEmisor(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return host === HOST_EMISOR || host.endsWith(`.${HOST_EMISOR}`);
}

/**
 * Returns uppercase 64-hex hash (RCTA decrypter is case-sensitive and rejects lowercase),
 * or `null` on missing/ambiguous hash or a well-formed URL on a foreign host.
 */
export function extraerHashRcta(texto: string): string | null {
  const limpio = texto.trim();
  if (limpio.length === 0) return null;

  if (RE_ESQUEMA_URL.test(limpio)) {
    let url: URL | null = null;
    try {
      url = new URL(limpio);
    } catch {
      // Looks like a link but does not parse: fall through to the hash scan.
    }
    if (url !== null && url.hostname.length > 0 && !esHostDelEmisor(url.hostname)) return null;
  }

  const hashes = new Set((limpio.match(RE_HASH) ?? []).map((h) => h.toUpperCase()));
  if (hashes.size !== 1) return null;
  return [...hashes][0]!;
}

/** Extracts RCTA hash from PDF "Ver Link" annotations instead of decoding the QR image. */
export function hashDeLinksPdf(links: readonly { uri: string }[]): string | null {
  for (const link of links) {
    const hash = extraerHashRcta(link.uri);
    if (hash !== null) return hash;
  }
  return null;
}
