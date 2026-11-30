/** Resolves only an active size of the tenant (`etiquetas.imprimir` gate); deactivated or missing sizes throw `NotFoundError`. */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { NotFoundError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { getEtiquetaTamanoActivo } from "../infrastructure/etiqueta-tamano-repository";
import type { EtiquetaTamano } from "../domain/etiqueta-tamano";

export const getTamanoParaImprimirQuery = defineQuery({
  name: "etiquetaTamanos.paraImprimir.ver",
  permiso: "etiquetas.imprimir",
  input: z.object({ tamanoId: uuid }).strict(),
  handler: async ({ tx, session, input }): Promise<EtiquetaTamano> => {
    const tamano = await getEtiquetaTamanoActivo(tx, session.tenantId, input.tamanoId);
    if (!tamano) throw new NotFoundError("El tamaño de etiqueta no existe o está dado de baja.");
    return tamano;
  },
});

export async function getTamanoParaImprimir(tamanoId: string): Promise<EtiquetaTamano> {
  return getTamanoParaImprimirQuery.execute({ tamanoId });
}
