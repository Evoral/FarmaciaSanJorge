/** Two permission gates (`config.ver` for admin, `etiquetas.generar` for printing). */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { getIncluirExcipientes as getIncluirExcipientesRepo } from "../infrastructure/etiqueta-hoja-repository";

export const getIncluirExcipientesQuery = defineQuery({
  name: "etiquetaHoja.incluirExcipientes.ver",
  permiso: "config.ver",
  input: z.object({}).strict(),
  handler: async ({ tx, session }): Promise<boolean> => getIncluirExcipientesRepo(tx, session.tenantId),
});

export const getIncluirExcipientesParaGenerarQuery = defineQuery({
  name: "etiquetaHoja.incluirExcipientes.paraGenerar",
  permiso: "etiquetas.generar",
  input: z.object({}).strict(),
  handler: async ({ tx, session }): Promise<boolean> => getIncluirExcipientesRepo(tx, session.tenantId),
});

export async function getIncluirExcipientes(): Promise<boolean> {
  return getIncluirExcipientesQuery.execute({});
}

export async function getIncluirExcipientesParaGenerar(): Promise<boolean> {
  return getIncluirExcipientesParaGenerarQuery.execute({});
}
