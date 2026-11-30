/**
 * Runs after receta commit in separate transactions so failures never roll back the receta (openspec/specs/presupuesto-receta/spec.md).
 * AuthorizationError is treated as a silent skip (e.g. cuenta de sector without permission).
 */
import { requireSession } from "@/shared/auth/session";
import { can } from "@/shared/auth/authorize";
import { AuthorizationError } from "@/shared/errors";
import { getLogger } from "@/shared/logging/logger";
import { generarFichaTecnica } from "@/modules/elaboracion/application/generar-ficha-tecnica";
import { FichaNoGenerableError } from "@/modules/elaboracion/domain/ficha-no-generable";
import { calcularCotizacionItem } from "@/modules/precios/application/calcular-cotizacion";
import { CotizacionNoCalculableError } from "@/modules/precios/application/cotizar-lineas";
import type { AvisoGeneracion, CodigoAviso } from "../domain/avisos-generacion";
import { getReceta } from "./get-receta";

function codigoDeError(error: unknown, contexto: { recetaId: string; itemRecetaId: string; paso: string }): CodigoAviso {
  if (error instanceof FichaNoGenerableError || error instanceof CotizacionNoCalculableError) return error.codigo;
  // Ids only: never log receta or paciente content.
  getLogger().warn({ error, ...contexto }, "generacion automatica: paso fallido");
  return "ERROR";
}

export async function generarFichasYCotizaciones(recetaId: string, opciones: { soloSiDesactualizadas: boolean }): Promise<AvisoGeneracion[]> {
  const avisos: AvisoGeneracion[] = [];
  try {
    const session = await requireSession();
    if (!can(session, "fichas.generar")) return [];
    let puedeCotizar = can(session, "cotizaciones.calcular");

    const receta = await getReceta(recetaId);
    if (!receta) return [];

    for (const [indice, item] of receta.items.entries()) {
      const numero = indice + 1;
      let generada: boolean;
      try {
        const ficha = await generarFichaTecnica({ itemRecetaId: item.id, soloSiDesactualizada: opciones.soloSiDesactualizadas });
        generada = ficha.generada;
      } catch (error) {
        if (error instanceof AuthorizationError) return [];
        avisos.push({ tipo: "ficha", item: numero, codigo: codigoDeError(error, { recetaId, itemRecetaId: item.id, paso: "ficha" }) });
        continue;
      }

      if (!puedeCotizar || !generada) continue;
      try {
        await calcularCotizacionItem({ itemRecetaId: item.id });
      } catch (error) {
        if (error instanceof AuthorizationError) {
          puedeCotizar = false;
          continue;
        }
        avisos.push({ tipo: "cotizacion", item: numero, codigo: codigoDeError(error, { recetaId, itemRecetaId: item.id, paso: "cotizacion" }) });
      }
    }
  } catch (error) {
    // Receta is already saved; manual generation links still work.
    getLogger().warn({ error, recetaId }, "generacion automatica: no se pudo iniciar");
  }
  return avisos;
}
