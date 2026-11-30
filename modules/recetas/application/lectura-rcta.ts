/**
 * Shared RCTA read for QR/PDF imports (openspec/specs/importacion-receta-qr/spec.md, importacion-receta-pdf/spec.md).
 * Runs in `prepare` outside any transaction and maps all failures here so raw errors do not surface as INTERNAL_ERROR.
 * Never exposes the hash or response body in errors.
 */
import { DomainError, ValidationError } from "@/shared/errors";
import type { CodigoErrorQr } from "../domain/receta-qr";
import type { AdvertenciaParser, BorradorReceta } from "../domain/receta-pdf-parser";
import { mapearRecetaRcta } from "../domain/receta-rcta-json";
import { consultarRecetaRcta } from "../infrastructure/receta-rcta-api.server";

export function errorDeLecturaRcta(codigo: CodigoErrorQr, mensajes: Readonly<Record<CodigoErrorQr, string>>, campo?: string): ValidationError | DomainError {
  if (codigo === "QR_INVALIDO") return new ValidationError(mensajes[codigo], campo ? { fields: [campo] } : undefined);
  return new DomainError(mensajes[codigo]);
}

export async function leerRecetaRcta(
  hash: string,
  mensajes: Readonly<Record<CodigoErrorQr, string>>,
  campo?: string,
): Promise<{ borrador: BorradorReceta; advertencias: AdvertenciaParser[] }> {
  const consulta = await consultarRecetaRcta(hash);
  if (!consulta.ok) throw errorDeLecturaRcta(consulta.codigo, mensajes, campo);
  const lectura = mapearRecetaRcta(consulta.json, hash);
  if (!lectura.ok) throw errorDeLecturaRcta(lectura.codigo, mensajes, campo);
  return { borrador: lectura.borrador, advertencias: lectura.advertencias };
}
