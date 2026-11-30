/**
 * Marks a receta paid/unpaid (openspec/specs/pago-receta/spec.md); valid after delivery (not gated on `esEstadoEditable`).
 * Server sets `pagadaEn`/`pagadaPorId`, never the client. Uses `audit: { skip: true }` so an idempotent no-op writes no audit row.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import type { CommandHandlerArgs } from "@/shared/usecase";
import { record as auditRecord } from "@/shared/audit";
import { DomainError, NotFoundError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { MENSAJE_PAGO_RECETA_ENTREGADA, decidirCambioPago, puedeDesmarcarPago, validarPagoModificable } from "../domain/pago";
import type { CambioPago } from "../domain/pago";
import { getPagoDeReceta, lockRecetaParaAccion, setPagoDeReceta } from "../infrastructure/receta-repository";

const marcarPagoRecetaInput = z.object({ id: uuid, pagada: z.boolean() });

export type MarcarPagoRecetaInput = z.infer<typeof marcarPagoRecetaInput>;

export const marcarPagoRecetaCommand = defineCommand({
  name: "recetas.marcarPago",
  permiso: "recetas.editar",
  input: marcarPagoRecetaInput,
  audit: {
    skip: true,
    reason: "Idempotent: asking for the state the receta already has changes nothing and leaves no row; a real change is audited here with audit.record in the same transaction.",
  },
  handler: async ({ tx, session, input }) => {
    const locked = await lockRecetaParaAccion(tx, session.tenantId, input.id);
    if (!locked) throw new NotFoundError("Receta no encontrada.");

    const cambio = await aplicarCambioPago({ tx, session }, input.id, input.pagada);

    return { output: { id: input.id, cambio } };
  },
});

/** Requires caller to have already locked the receta via `lockRecetaParaAccion`. */
export async function aplicarCambioPago({ tx, session }: Pick<CommandHandlerArgs<unknown>, "tx" | "session">, id: string, pagada: boolean): Promise<CambioPago> {
  const actual = await getPagoDeReceta(tx, session.tenantId, id);
  if (!actual) throw new NotFoundError("Receta no encontrada.");

  validarPagoModificable(actual.estado);

  const cambio = decidirCambioPago(actual.pagada, pagada);
  if (cambio === "desmarcar" && !puedeDesmarcarPago(actual.estado)) {
    throw new DomainError(MENSAJE_PAGO_RECETA_ENTREGADA);
  }
  if (cambio !== "sin-cambio") {
    await setPagoDeReceta(tx, session.tenantId, id, pagada, session.usuario.id);
    await auditRecord(tx, {
      tenantId: session.tenantId,
      usuarioId: session.usuario.id,
      entidad: "receta",
      entidadId: id,
      accion: TipoAccion.MODIFICAR,
      valorAnterior: { pagada: actual.pagada },
      valorNuevo: { pagada },
    });
  }
  return cambio;
}

export async function marcarPagoReceta(input: MarcarPagoRecetaInput): Promise<{ id: string; cambio: CambioPago }> {
  return marcarPagoRecetaCommand.execute(input);
}
