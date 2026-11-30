/**
 * Active sizes that fit the sheet (`openspec/specs/hoja-etiquetas/spec.md` R5), gated on `etiquetas.imprimir` (FAR/DT).
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { entraEnHoja } from "../domain/etiqueta-hoja";
import { getEtiquetaHoja } from "../infrastructure/etiqueta-hoja-repository";
import { listEtiquetaTamanosActivos } from "../infrastructure/etiqueta-tamano-repository";
import type { EtiquetaTamano } from "../domain/etiqueta-tamano";

export const listTamanosParaImprimirQuery = defineQuery({
  name: "etiquetaTamanos.paraImprimir",
  permiso: "etiquetas.imprimir",
  input: z.object({}).strict(),
  handler: async ({ tx, session }): Promise<EtiquetaTamano[]> => {
    const hoja = await getEtiquetaHoja(tx, session.tenantId);
    const activos = await listEtiquetaTamanosActivos(tx, session.tenantId);
    return activos.filter((tamano) => entraEnHoja(hoja, tamano));
  },
});

export async function listTamanosParaImprimir(): Promise<EtiquetaTamano[]> {
  return listTamanosParaImprimirQuery.execute({});
}
