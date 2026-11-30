/**
 * HTTP adapter for MisRx API (openspec/specs/importacion-receta-qr/spec.md).
 * Never logs or throws (failures are return values). Only a 404 with JSON matching `"inexistente"` means
 * `QR_INVALIDO`; a bare 404 means the endpoint moved (`RCTA_NO_DISPONIBLE`).
 */
import "server-only";
import type { CodigoErrorQr } from "../domain/receta-qr";
import { RE_TOKEN_MISRX } from "../domain/receta-misrx";
import { descartarCuerpo, esJson, leerCuerpoAcotado, TIMEOUT_RCTA_MS, type ResultadoConsultaRcta } from "./receta-rcta-api.server";

export const ENDPOINT_MISRX = "https://misrx.com.ar/wsmvd/api/prestacion";

const RE_RECETA_INEXISTENTE = /inexistente/i;
const fallo = (codigo: CodigoErrorQr): ResultadoConsultaRcta => ({ ok: false, codigo });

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
  if (status === 404 && esJson(respuesta)) {
    const texto = await leerCuerpoAcotado(respuesta);
    return fallo(texto !== null && RE_RECETA_INEXISTENTE.test(texto) ? "QR_INVALIDO" : "RCTA_NO_DISPONIBLE");
  }
  await descartarCuerpo(respuesta);
  return fallo(status === 400 || status === 422 ? "QR_INVALIDO" : "RCTA_NO_DISPONIBLE");
}

/** `token` must already be the canonical lowercase UUID from `extraerTokenMisrx`. */
export async function consultarRecetaMisrx(token: string): Promise<ResultadoConsultaRcta> {
  if (!RE_TOKEN_MISRX.test(token)) return fallo("QR_INVALIDO");
  try {
    const respuesta = await fetch(`${ENDPOINT_MISRX}?token=${token}`, {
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
