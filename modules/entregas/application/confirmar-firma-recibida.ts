/**
 * `confirmarFirmaRecibida`: atomically records the returned signed constancia and moves the receta to ENTREGADA.
 * Write order matters for DB invariants: mark paid if needed (INV-R14) -> update entrega.firma_recibida -> update receta
 * estado (INV-ENT-002). See openspec/specs/pago-receta/spec.md P4.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { record as auditRecord } from "@/shared/audit";
import { DomainError, InvariantViolationError, NotFoundError, mapDbError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { MENSAJE_ENTREGA_REQUIERE_PAGO, puedeConfirmarFirmaRecibida, validarPagoAlEntregar } from "../domain/entrega";
import { lockRecetaParaAccion, getRecetaParaEntrega, getEntregaPorReceta, confirmarFirmaYEntregar, marcarRecetaPagada } from "../infrastructure/entrega-repository";

const confirmarFirmaRecibidaInput = z.object({
  recetaId: uuid,
  /** Raise-only: marks the receta paid in this same transaction. */
  pagada: z.boolean().default(false),
});

export type ConfirmarFirmaRecibidaInput = z.input<typeof confirmarFirmaRecibidaInput>;

export const confirmarFirmaRecibidaCommand = defineCommand({
  name: "entregas.firma.confirmar",
  permiso: "entregas.registrar",
  input: confirmarFirmaRecibidaInput,
  audit: { entidad: "entrega", accion: TipoAccion.CONFIRMAR },
  handler: async ({ tx, session, input }) => {
    const locked = await lockRecetaParaAccion(tx, session.tenantId, input.recetaId);
    if (!locked) throw new NotFoundError("Receta no encontrada.");

    const receta = await getRecetaParaEntrega(tx, session.tenantId, input.recetaId);
    if (!receta) throw new NotFoundError("Receta no encontrada.");

    if (!puedeConfirmarFirmaRecibida(receta.estado)) {
      throw new DomainError(`La receta está en estado ${receta.estado}: no hay un retorno pendiente de confirmar.`);
    }

    const entrega = await getEntregaPorReceta(tx, session.tenantId, input.recetaId);
    if (!entrega || entrega.modalidad !== "ENVIO") {
      throw new NotFoundError("No se encontró el registro de envío correspondiente a esta receta.");
    }
    if (entrega.firmaRecibida) {
      throw new DomainError("El retorno de esta entrega ya fue confirmado.");
    }

    validarPagoAlEntregar({ yaPagada: receta.pagada, pagarAhora: input.pagada });

    try {
      const marcarPago = input.pagada && !receta.pagada;
      if (marcarPago) {
        await marcarRecetaPagada(tx, session.tenantId, input.recetaId, session.usuario.id);
        await auditRecord(tx, {
          tenantId: session.tenantId,
          usuarioId: session.usuario.id,
          entidad: "receta",
          entidadId: input.recetaId,
          accion: TipoAccion.MODIFICAR,
          valorAnterior: { pagada: false },
          valorNuevo: { pagada: true },
          contexto: { origen: "entrega" },
        });
      }

      await confirmarFirmaYEntregar(tx, session.tenantId, { recetaId: input.recetaId, entregaId: entrega.id });

      return {
        output: { id: entrega.id, recetaId: input.recetaId },
        audit: {
          entidadId: entrega.id,
          valorAnterior: { firmaRecibida: false, estadoReceta: "ENVIADA_PEND_FIRMA", pagada: receta.pagada },
          valorNuevo: { firmaRecibida: true, estadoReceta: "ENTREGADA", pagada: true },
        },
      };
    } catch (e) {
      const mapped = mapDbError(e);
      if (mapped instanceof InvariantViolationError) {
        throw new DomainError(mapped.invariantCode === "INV-R14" ? MENSAJE_ENTREGA_REQUIERE_PAGO : "No se pudo confirmar el retorno.", { cause: mapped });
      }
      throw mapped;
    }
  },
});

export async function confirmarFirmaRecibida(input: ConfirmarFirmaRecibidaInput): Promise<{ id: string; recetaId: string }> {
  return confirmarFirmaRecibidaCommand.execute(input);
}
