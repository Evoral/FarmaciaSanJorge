/**
 * Releases a preparación's stock reservas and discards it in one transaction
 * (openspec/specs/reserva-stock-preparacion/spec.md R14), leaving the receta estado unchanged.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { descartarPreparacionEnTx } from "./descartar-preparacion";
import { lockPreparacionParaAccion } from "../infrastructure/preparacion-repository";
import { listReservasDePreparacion } from "../infrastructure/reserva-repository";

export const MOTIVO_LIBERAR_RESERVA = "Reserva de stock liberada.";

const liberarReservaStockInput = z.object({ preparacionId: uuid });

export const liberarReservaStockCommand = defineCommand({
  name: "preparaciones.liberarReserva",
  permiso: "preparaciones.descartar",
  input: liberarReservaStockInput,
  audit: { entidad: "preparacion", accion: TipoAccion.DESCARTAR },
  handler: async ({ tx, session, input }) => {
    // Read reservas under the preparación's lock (`descartarPreparacionEnTx` re-locks in the same tx).
    if (!(await lockPreparacionParaAccion(tx, session.tenantId, input.preparacionId))) {
      throw new NotFoundError("Preparación no encontrada.");
    }
    const reservas = await listReservasDePreparacion(tx, session.tenantId, input.preparacionId);
    if (reservas.length === 0) {
      throw new DomainError("Esta preparación no tiene stock reservado.");
    }

    await descartarPreparacionEnTx(tx, session, input.preparacionId, MOTIVO_LIBERAR_RESERVA);

    return {
      output: { id: input.preparacionId },
      audit: {
        entidadId: input.preparacionId,
        motivo: MOTIVO_LIBERAR_RESERVA,
        valorNuevo: {
          estado: "DESCARTADA",
          reservaStockLiberada: reservas
            .filter((r) => r.cantidad !== "0")
            .map((r) => ({ lineaPesajeId: r.lineaPesajeId, partidaId: r.partidaId, cantidad: r.cantidad })),
        },
      },
    };
  },
});

export async function liberarReservaStock(preparacionId: string): Promise<{ id: string }> {
  return liberarReservaStockCommand.execute({ preparacionId });
}
