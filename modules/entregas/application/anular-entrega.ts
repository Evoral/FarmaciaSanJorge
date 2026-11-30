/**
 * `anularEntrega` (openspec/specs/anular-entrega/spec.md): reverts a mistaken entrega (ENTREGADA/ENVIADA_PEND_FIRMA -> PREPARADA)
 * without touching libro or stock. Locks the receta before reading, then writes in DB-invariant order:
 * copy to `entrega_anulada` and delete (INV-ENT-004) -> update receta estado (INV-R08) -> optionally clear payment (INV-R14).
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { record as auditRecord } from "@/shared/audit";
import { DomainError, InvariantViolationError, NotFoundError, mapDbError } from "@/shared/errors";
import { mensajeGlobalParaInvariante } from "@/shared/errors/mensajes-invariantes";
import { nonEmptyString, uuid } from "@/shared/validation";
import { MENSAJE_ANULAR_ENTREGA_ARCHIVADA, puedeAnularEntrega, validarAnularEntrega } from "../domain/entrega";
import {
  actualizarEstadoReceta,
  desmarcarRecetaPagada,
  getItemsParaEntrega,
  getRecetaParaEntrega,
  lockRecetaParaAccion,
  moverEntregaAAnuladas,
  recetaEstaArchivada,
} from "../infrastructure/entrega-repository";

const anularEntregaInput = z.object({
  recetaId: uuid,
  motivo: nonEmptyString,
  /** Raise-only clearance: only clears an already-paid flag when the payment was also a mistake. */
  marcarImpaga: z.boolean().default(false),
});

export type AnularEntregaInput = z.input<typeof anularEntregaInput>;

function mensajeParaInvariante(codigo: string): string {
  if (codigo === "INV-R08") return MENSAJE_ANULAR_ENTREGA_ARCHIVADA;
  return mensajeGlobalParaInvariante(codigo) ?? "No se pudo anular la entrega.";
}

export const anularEntregaCommand = defineCommand({
  name: "entregas.anular",
  permiso: "entregas.registrar",
  input: anularEntregaInput,
  audit: { entidad: "entrega", accion: TipoAccion.ANULAR },
  handler: async ({ tx, session, input }) => {
    const locked = await lockRecetaParaAccion(tx, session.tenantId, input.recetaId);
    if (!locked) throw new NotFoundError("Receta no encontrada.");

    const receta = await getRecetaParaEntrega(tx, session.tenantId, input.recetaId);
    if (!receta) throw new NotFoundError("Receta no encontrada.");
    if (!puedeAnularEntrega(receta.estado)) {
      throw new DomainError("La receta no tiene una entrega registrada para anular.");
    }

    validarAnularEntrega({
      archivada: await recetaEstaArchivada(tx, session.tenantId, input.recetaId),
      items: await getItemsParaEntrega(tx, session.tenantId, input.recetaId),
    });

    try {
      const entrega = await moverEntregaAAnuladas(tx, {
        tenantId: session.tenantId,
        recetaId: input.recetaId,
        motivo: input.motivo,
        anuladaPorId: session.usuario.id,
      });
      if (!entrega) throw new DomainError("La receta no tiene una entrega registrada para anular.");

      await actualizarEstadoReceta(tx, session.tenantId, input.recetaId, "PREPARADA");

      const desmarcarPago = input.marcarImpaga && receta.pagada;
      if (desmarcarPago) {
        await desmarcarRecetaPagada(tx, session.tenantId, input.recetaId);
        await auditRecord(tx, {
          tenantId: session.tenantId,
          usuarioId: session.usuario.id,
          entidad: "receta",
          entidadId: input.recetaId,
          accion: TipoAccion.MODIFICAR,
          valorAnterior: { pagada: true },
          valorNuevo: { pagada: false },
          contexto: { origen: "anular-entrega" },
        });
      }

      return {
        output: { recetaId: input.recetaId },
        audit: {
          entidadId: entrega.entregaId,
          motivo: input.motivo,
          valorAnterior: { estadoReceta: receta.estado, modalidad: entrega.modalidad, pagada: receta.pagada },
          valorNuevo: { estadoReceta: "PREPARADA", pagada: receta.pagada && !desmarcarPago },
        },
      };
    } catch (e) {
      const mapped = mapDbError(e);
      if (mapped instanceof InvariantViolationError) {
        throw new DomainError(mensajeParaInvariante(mapped.invariantCode), { cause: mapped });
      }
      throw mapped;
    }
  },
});

export async function anularEntrega(input: AnularEntregaInput): Promise<{ recetaId: string }> {
  return anularEntregaCommand.execute(input);
}
