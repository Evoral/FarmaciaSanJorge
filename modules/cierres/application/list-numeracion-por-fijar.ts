/** INV-L26: libros whose starting number the cierre of `fecha` would permanently fix. */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { fechaIso } from "../domain/filtros";
import { listLibrosPorFijarNumeracion, type LibroPorFijarNumeracion } from "../infrastructure/cierre-repository";

export type NumeracionPorFijarItem = LibroPorFijarNumeracion;

export const listNumeracionPorFijarQuery = defineQuery({
  name: "cierres.numeracion.por_fijar",
  permiso: "cierres.ver",
  input: z.object({ fecha: fechaIso }),
  handler: async ({ tx, session, input }): Promise<NumeracionPorFijarItem[]> => listLibrosPorFijarNumeracion(tx, session.tenantId, input.fecha, { bloquear: false }),
});

export async function listNumeracionPorFijar(fecha: string): Promise<NumeracionPorFijarItem[]> {
  return listNumeracionPorFijarQuery.execute({ fecha });
}
