/**
 * Reverts a toma so the receta returns to Pendientes; refused while any ítem has a preparación INICIADA.
 * Locks the receta row `FOR UPDATE` before reading so a concurrent `iniciar` either commits first (seen here)
 * or waits and re-takes the receta, never leaving an INICIADA preparación on an untaken receta.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { NotFoundError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { validarCancelarToma } from "../domain/toma";
import { clearTomaDeReceta, getAvanceItemsDeReceta, getTomaDeReceta, lockRecetaParaTransicion } from "../infrastructure/preparacion-repository";

const cancelarTomaInput = z.object({ recetaId: uuid });

export interface CancelarTomaInput {
  recetaId: string;
}

export const cancelarTomaCommand = defineCommand({
  name: "preparaciones.cancelarToma",
  permiso: "preparaciones.iniciar",
  input: cancelarTomaInput,
  audit: { entidad: "receta", accion: TipoAccion.MODIFICAR },
  handler: async ({ tx, session, input }) => {
    const locked = await lockRecetaParaTransicion(tx, session.tenantId, input.recetaId);
    if (!locked) throw new NotFoundError("Receta no encontrada.");

    const receta = await getTomaDeReceta(tx, session.tenantId, input.recetaId);
    if (!receta) throw new NotFoundError("Receta no encontrada.");
    const items = await getAvanceItemsDeReceta(tx, session.tenantId, input.recetaId);

    validarCancelarToma({ numeroInterno: receta.numeroInterno, tomadaPorId: receta.tomadaPorId, items });

    await clearTomaDeReceta(tx, session.tenantId, input.recetaId);

    return {
      output: { id: input.recetaId },
      audit: {
        entidadId: input.recetaId,
        valorAnterior: {
          receta: `Receta Nº ${receta.numeroInterno}`,
          tomadaPor: receta.tomadaPorNombre,
          tomadaEn: receta.tomadaEn ? receta.tomadaEn.toISOString() : null,
        },
        valorNuevo: { tomadaPor: null, tomadaEn: null },
      },
    };
  },
});

export async function cancelarToma(input: CancelarTomaInput): Promise<{ id: string }> {
  return cancelarTomaCommand.execute(input);
}
