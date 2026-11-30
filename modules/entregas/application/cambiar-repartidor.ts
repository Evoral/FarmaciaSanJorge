/**
 * `cambiarRepartidor` (openspec/specs/envios-repartidores/spec.md E5/E7): reassigns an ENVIO while ENVIADA_PEND_FIRMA (never
 * clears it, INV-ENT-005). Locks the receta before reading to serialize with `registrarEntrega`, and rejects no-op changes.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { DomainError, InvariantViolationError, NotFoundError, ValidationError, mapDbError } from "@/shared/errors";
import { mensajeGlobalParaInvariante } from "@/shared/errors/mensajes-invariantes";
import { uuid } from "@/shared/validation";
import { puedeCambiarRepartidor, validarRepartidorAsignable } from "../domain/entrega";
import {
  cambiarRepartidorDeEntrega,
  getEntregaPorReceta,
  getRecetaParaEntrega,
  getRepartidorParaAsignar,
  lockRecetaParaAccion,
} from "../infrastructure/entrega-repository";

const cambiarRepartidorInput = z.object({
  recetaId: uuid,
  repartidorId: uuid,
});

export type CambiarRepartidorInput = z.input<typeof cambiarRepartidorInput>;

export const MENSAJE_MISMO_REPARTIDOR = "El envío ya tiene asignado a ese repartidor.";

export const cambiarRepartidorCommand = defineCommand({
  name: "entregas.repartidor.cambiar",
  permiso: "entregas.registrar",
  input: cambiarRepartidorInput,
  audit: { entidad: "entrega", accion: TipoAccion.MODIFICAR },
  handler: async ({ tx, session, input }) => {
    const locked = await lockRecetaParaAccion(tx, session.tenantId, input.recetaId);
    if (!locked) throw new NotFoundError("Receta no encontrada.");

    const receta = await getRecetaParaEntrega(tx, session.tenantId, input.recetaId);
    if (!receta) throw new NotFoundError("Receta no encontrada.");
    if (!puedeCambiarRepartidor(receta.estado)) {
      throw new DomainError("El repartidor solo se puede cambiar mientras el envío espera su retorno.");
    }

    const entrega = await getEntregaPorReceta(tx, session.tenantId, input.recetaId);
    if (!entrega || entrega.modalidad !== "ENVIO") {
      throw new NotFoundError("No se encontró el registro de envío correspondiente a esta receta.");
    }
    if (entrega.repartidorId === input.repartidorId) {
      throw new ValidationError(MENSAJE_MISMO_REPARTIDOR, { fields: ["repartidorId"] });
    }

    validarRepartidorAsignable(await getRepartidorParaAsignar(tx, session.tenantId, input.repartidorId));

    try {
      await cambiarRepartidorDeEntrega(tx, session.tenantId, entrega.id, input.repartidorId);
    } catch (e) {
      const mapped = mapDbError(e);
      if (mapped instanceof InvariantViolationError) {
        throw new DomainError(mensajeGlobalParaInvariante(mapped.invariantCode) ?? "No se pudo cambiar el repartidor.", { cause: mapped });
      }
      throw mapped;
    }

    return {
      output: { id: entrega.id, recetaId: input.recetaId, repartidorId: input.repartidorId },
      audit: {
        entidadId: entrega.id,
        valorAnterior: { repartidorId: entrega.repartidorId },
        valorNuevo: { repartidorId: input.repartidorId },
      },
    };
  },
});

export async function cambiarRepartidor(input: CambiarRepartidorInput): Promise<{ id: string; recetaId: string; repartidorId: string }> {
  return cambiarRepartidorCommand.execute(input);
}
