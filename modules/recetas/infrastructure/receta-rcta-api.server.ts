/**
 * HTTP adapter for RCTA decrypter (openspec/specs/importacion-receta-qr/spec.md).
 * Never logs or throws (an undici `cause` could leak the request hash); only 500/404 with
 * `/recipe does not exist/i` or 400/422 mean `QR_INVALIDO` (a bare 404 means the endpoint moved).
 */
import "server-only";
import type { CodigoErrorQr } from "../domain/receta-qr";

export const ENDPOINT_RCTA = "https://decrypter.verumrp.com.ar/api/RecipeDecryption/WithPrescription";
export const TIMEOUT_RCTA_MS = 8000;
/** Applies to both receta and error response bodies. */
export const MAX_BYTES_RESPUESTA_RCTA = 64 * 1024;

export type ResultadoConsultaRcta = { ok: true; json: unknown } | { ok: false; codigo: CodigoErrorQr };

/** RCTA decrypter is case-sensitive and rejects lowercase hashes. */
const RE_HASH = /^[0-9A-F]{64}$/;
const RE_CONTENT_TYPE_JSON = /^application\/(?:[a-z0-9.+-]+\+)?json\s*(?:;|$)/i;
const RE_RECETA_INEXISTENTE = /recipe does not exist/i;
/** Only 4xx statuses where the API judged the hash itself invalid; other 4xx mean blocked/moved. */
const STATUS_HASH_RECHAZADO: ReadonlySet<number> = new Set([400, 422]);
/** Statuses whose JSON body is checked for "does not exist" (500 in practice, 404 as fallback). */
const STATUS_CON_CUERPO_RECETA_INEXISTENTE: ReadonlySet<number> = new Set([500, 404]);

const fallo = (codigo: CodigoErrorQr): ResultadoConsultaRcta => ({ ok: false, codigo });

/** Streams and cancels at `MAX_BYTES_RESPUESTA_RCTA` so oversized/endless bodies are never buffered. */
export async function leerCuerpoAcotado(respuesta: Response): Promise<string | null> {
  const declarado = Number(respuesta.headers.get("content-length"));
  const lector = respuesta.body?.getReader();
  if (!lector) return "";
  if (Number.isFinite(declarado) && declarado > MAX_BYTES_RESPUESTA_RCTA) {
    await lector.cancel().catch(() => undefined);
    return null;
  }
  const trozos: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES_RESPUESTA_RCTA) {
      await lector.cancel().catch(() => undefined);
      return null;
    }
    trozos.push(value);
  }
  return Buffer.concat(trozos).toString("utf8");
}

export const esJson = (respuesta: Response): boolean => RE_CONTENT_TYPE_JSON.test(respuesta.headers.get("content-type")?.trim() ?? "");

export const descartarCuerpo = (respuesta: Response): Promise<void> => (respuesta.body?.cancel() ?? Promise.resolve()).catch(() => undefined);

async function clasificar(respuesta: Response): Promise<ResultadoConsultaRcta> {
  const { status } = respuesta;
  if (status >= 200 && status < 300) {
    if (!esJson(respuesta)) {
      await descartarCuerpo(respuesta);
      return fallo("FORMATO_INESPERADO");
    }
    const texto = await leerCuerpoAcotado(respuesta);
    if (texto === null) return fallo("FORMATO_INESPERADO");
    if (texto.trim() === "") return fallo("QR_INVALIDO");
    try {
      return { ok: true, json: JSON.parse(texto) as unknown };
    } catch {
      return fallo("FORMATO_INESPERADO");
    }
  }

  if (STATUS_CON_CUERPO_RECETA_INEXISTENTE.has(status) && esJson(respuesta)) {
    const texto = await leerCuerpoAcotado(respuesta);
    return fallo(texto !== null && RE_RECETA_INEXISTENTE.test(texto) ? "QR_INVALIDO" : "RCTA_NO_DISPONIBLE");
  }
  await descartarCuerpo(respuesta);
  return fallo(STATUS_HASH_RECHAZADO.has(status) ? "QR_INVALIDO" : "RCTA_NO_DISPONIBLE");
}

/** `hash` must already be canonical uppercase 64-hex from `extraerHashRcta` (never normalized here). */
export async function consultarRecetaRcta(hash: string): Promise<ResultadoConsultaRcta> {
  if (!RE_HASH.test(hash)) return fallo("QR_INVALIDO");
  try {
    const respuesta = await fetch(`${ENDPOINT_RCTA}?hashedRecipe=${hash}`, {
      method: "GET",
      headers: { accept: "application/json" },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_RCTA_MS),
    });
    return await clasificar(respuesta);
  } catch {
    return fallo("RCTA_NO_DISPONIBLE");
  }
}
