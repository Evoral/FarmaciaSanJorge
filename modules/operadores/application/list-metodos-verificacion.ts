import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import type { MetodoVerificacionConfig } from "../domain/metodos-verificacion";
import { listMetodosVerificacion as listMetodosVerificacionRepo } from "../infrastructure/operadores-repository";

export const listMetodosVerificacionQuery = defineQuery({
  name: "operadores.metodosVerificacion.listar",
  permiso: "config.ver",
  input: z.object({}),
  handler: async ({ tx, session }): Promise<MetodoVerificacionConfig[]> => listMetodosVerificacionRepo(tx, session.tenantId),
});

export async function listMetodosVerificacion(): Promise<MetodoVerificacionConfig[]> {
  return listMetodosVerificacionQuery.execute({});
}
