/**
 * First step of QR import (openspec/specs/importacion-receta-qr/spec.md).
 * Runs external fetch in `prepare` outside any tx; fetch target is never derived from raw input
 * (only validated hash/token), and invalid codes fail before any network call.
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { acotarAvisos, type VistaPreviaImportacion } from "../domain/importacion-receta";
import { extraerHashRcta, MENSAJES_LECTURA_QR } from "../domain/receta-qr";
import { extraerTokenMisrx, MENSAJES_LECTURA_QR_MISRX } from "../domain/receta-misrx";
import { errorDeLecturaRcta, leerRecetaRcta } from "./lectura-rcta";
import { leerRecetaMisrx } from "./lectura-misrx";
import { construirVistaPrevia } from "./leer-receta-pdf";

/** A real receta link is ~100 characters; the cap only bounds what the hash scan has to read. */
export const MAX_LARGO_CODIGO_QR = 2048;
const leerRecetaQrInput = z.object({ codigo: z.string().max(MAX_LARGO_CODIGO_QR) });

export const leerRecetaQrQuery = defineQuery({
  name: "recetas.importar.leerQr",
  permiso: "recetas.crear",
  input: leerRecetaQrInput,
  prepare: async ({ input }) => {
    const hash = extraerHashRcta(input.codigo);
    if (hash !== null) return leerRecetaRcta(hash, MENSAJES_LECTURA_QR, "codigo");
    const token = extraerTokenMisrx(input.codigo);
    if (token !== null) return leerRecetaMisrx(token, MENSAJES_LECTURA_QR_MISRX, "codigo");
    throw errorDeLecturaRcta("QR_INVALIDO", MENSAJES_LECTURA_QR, "codigo");
  },
  handler: async ({ tx, session, prepared }): Promise<VistaPreviaImportacion> => {
    const vista = await construirVistaPrevia(tx, session.tenantId, prepared.borrador, prepared.advertencias, "QR");
    return { ...vista, advertencias: acotarAvisos(vista.advertencias) };
  },
});

export async function leerRecetaQr(codigo: unknown): Promise<VistaPreviaImportacion> {
  return leerRecetaQrQuery.execute({ codigo });
}
