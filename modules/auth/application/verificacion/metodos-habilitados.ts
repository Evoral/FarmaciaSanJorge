/**
 * Lists the operador verification methods enabled for the current farmacia (openspec/specs/cuentas-de-sector/spec.md).
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { METODOS_VERIFICACION } from "../../domain/verificacion/catalogo";
import type { MetodoVerificacion } from "../../domain/verificacion/metodo";
import { loadMetodosHabilitados } from "../../infrastructure/session-repository";

export const metodosVerificacionHabilitadosQuery = defineQuery({
  name: "auth.verificacion.metodosHabilitados",
  permiso: "auth.login",
  input: z.object({}),
  handler: async ({ tx, session }): Promise<MetodoVerificacion[]> => {
    const habilitados = await loadMetodosHabilitados(tx, session.tenantId);
    return METODOS_VERIFICACION.filter((metodo) => habilitados.has(metodo));
  },
});

export async function metodosVerificacionHabilitados(): Promise<MetodoVerificacion[]> {
  return metodosVerificacionHabilitadosQuery.execute({});
}
