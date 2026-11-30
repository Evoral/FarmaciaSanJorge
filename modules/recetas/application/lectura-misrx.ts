/**
 * Shared MisRx read for QR/PDF imports (openspec/specs/importacion-receta-qr/spec.md).
 * Runs in `prepare` outside any transaction; never exposes token or response body in errors.
 */
import type { CodigoErrorQr } from "../domain/receta-qr";
import type { AdvertenciaParser, BorradorReceta } from "../domain/receta-pdf-parser";
import { mapearRecetaMisrx } from "../domain/receta-misrx";
import { consultarRecetaMisrx } from "../infrastructure/receta-misrx-api.server";
import { errorDeLecturaRcta } from "./lectura-rcta";

export async function leerRecetaMisrx(
  token: string,
  mensajes: Readonly<Record<CodigoErrorQr, string>>,
  campo?: string,
): Promise<{ borrador: BorradorReceta; advertencias: AdvertenciaParser[] }> {
  const consulta = await consultarRecetaMisrx(token);
  if (!consulta.ok) throw errorDeLecturaRcta(consulta.codigo, mensajes, campo);
  const lectura = mapearRecetaMisrx(consulta.json, token);
  if (!lectura.ok) throw errorDeLecturaRcta(lectura.codigo, mensajes, campo);
  return { borrador: lectura.borrador, advertencias: lectura.advertencias };
}
