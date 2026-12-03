/**
 * Replaces the farmacia's optional operador verification methods (openspec/specs/cuentas-de-sector/spec.md);
 * takes effect on the next request. `PIN` is always enabled and never stored. `entidadId` is `tenantId` because
 * `fsj.metodo_verificacion_habilitado` has no surrogate id and models the whole farmacia config.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { DomainError } from "@/shared/errors";
import { METODOS_CONFIGURABLES, esMetodoConfigurable } from "@/modules/auth/domain/verificacion/catalogo";
import type { MetodoVerificacion } from "@/modules/auth/domain/verificacion/metodo";
import { diferenciaMetodosVerificacion, ordenarMetodosVerificacion } from "../domain/metodos-verificacion";
import { getMetodosHabilitados, lockMetodosHabilitados, replaceMetodosHabilitados } from "../infrastructure/operadores-repository";

const configurarMetodosVerificacionInput = z.object({
  metodos: z
    .array(
      z.string().refine(esMetodoConfigurable, {
        message: "Ese método no es configurable.",
      }),
    )
    .max(METODOS_CONFIGURABLES.length),
});

export type ConfigurarMetodosVerificacionInput = {
  metodos: readonly string[];
};

export const configurarMetodosVerificacionCommand = defineCommand({
  name: "operadores.metodosVerificacion.configurar",
  permiso: "config.editar",
  input: configurarMetodosVerificacionInput,
  audit: { entidad: "metodo_verificacion_habilitado", accion: TipoAccion.MODIFICAR },
  handler: async ({ tx, session, input }) => {
    await lockMetodosHabilitados(tx, session.tenantId);
    const antes = await getMetodosHabilitados(tx, session.tenantId);
    const despues = ordenarMetodosVerificacion(input.metodos);
    const { activados, desactivados } = diferenciaMetodosVerificacion(antes, despues);
    if (activados.length === 0 && desactivados.length === 0) {
      throw new DomainError("No hay cambios para guardar.");
    }

    await replaceMetodosHabilitados(tx, session.tenantId, despues);

    return {
      output: { metodos: despues },
      audit: {
        entidadId: session.tenantId,
        valorAnterior: { metodos: antes },
        valorNuevo: { metodos: despues, activados, desactivados },
      },
    };
  },
});

export async function configurarMetodosVerificacion(input: ConfigurarMetodosVerificacionInput): Promise<{ metodos: MetodoVerificacion[] }> {
  return configurarMetodosVerificacionCommand.execute(input);
}
