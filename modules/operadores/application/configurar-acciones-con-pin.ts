/**
 * Replaces the farmacia's PIN-required acciones (openspec/specs/cuentas-de-sector/spec.md); takes effect on the next
 * request (no cache). Switching one off attributes its acts to the shared account. `entidadId` is `tenantId` because
 * `fsj.accion_con_pin` has no surrogate id and models the whole farmacia config.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { DomainError } from "@/shared/errors";
import { PERMISOS_CON_PIN_CONFIGURABLES } from "@/modules/auth/domain/permisos";
import { diferenciaAccionesConPin, ordenarAccionesConPin } from "../domain/acciones-con-pin";
import { getCodigosConPin, replaceAccionesConPin } from "../infrastructure/operadores-repository";

const configurarAccionesConPinInput = z.object({
  acciones: z.array(z.enum(PERMISOS_CON_PIN_CONFIGURABLES)).max(PERMISOS_CON_PIN_CONFIGURABLES.length),
});

export type ConfigurarAccionesConPinInput = z.infer<typeof configurarAccionesConPinInput>;

export const configurarAccionesConPinCommand = defineCommand({
  name: "operadores.accionesConPin.configurar",
  permiso: "config.editar",
  input: configurarAccionesConPinInput,
  audit: { entidad: "accion_con_pin", accion: TipoAccion.MODIFICAR },
  handler: async ({ tx, session, input }) => {
    const antes = await getCodigosConPin(tx, session.tenantId);
    const despues = ordenarAccionesConPin(input.acciones);
    const { activadas, desactivadas } = diferenciaAccionesConPin(antes, despues);
    if (activadas.length === 0 && desactivadas.length === 0) {
      throw new DomainError("No hay cambios para guardar.");
    }

    await replaceAccionesConPin(tx, session.tenantId, despues);

    return {
      output: { acciones: despues },
      audit: {
        entidadId: session.tenantId,
        valorAnterior: { acciones: antes },
        valorNuevo: { acciones: despues, activadas, desactivadas },
      },
    };
  },
});

export async function configurarAccionesConPin(input: ConfigurarAccionesConPinInput): Promise<{ acciones: string[] }> {
  return configurarAccionesConPinCommand.execute(input);
}
