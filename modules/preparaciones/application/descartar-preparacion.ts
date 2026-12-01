/**
 * Discards an INICIADA preparación without touching stock (INV-P05 DB trigger enforces INICIADA).
 * Refuses preparaciones with stock reservas (those must be released via `liberarReservaStock`,
 * openspec/specs/reserva-stock-preparacion/spec.md R14). Never rolls back the receta's estado (INV-R08).
 */
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { DomainError, NotFoundError } from "@/shared/errors";
import { uuid, nonEmptyString } from "@/shared/validation";
import { lockPreparacionParaAccion, getPreparacionParaAccion, updatePreparacionDescartada } from "../infrastructure/preparacion-repository";
import { deleteReservasDePreparacion, listReservasDePreparacion } from "../infrastructure/reserva-repository";

const descartarPreparacionInput = z.object({ preparacionId: uuid, motivo: nonEmptyString });

export interface DescartarPreparacionInput {
  preparacionId: string;
  motivo: string;
}

export const descartarPreparacionCommand = defineCommand({
  name: "preparaciones.descartar",
  permiso: "preparaciones.descartar",
  input: descartarPreparacionInput,
  audit: { entidad: "preparacion", accion: TipoAccion.DESCARTAR },
  handler: async ({ tx, session, input }) => {
    // Checked under the preparación's lock (`descartarPreparacionEnTx` re-locks it in the same tx).
    if (!(await lockPreparacionParaAccion(tx, session.tenantId, input.preparacionId))) {
      throw new NotFoundError("Preparación no encontrada.");
    }
    if ((await listReservasDePreparacion(tx, session.tenantId, input.preparacionId)).length > 0) {
      throw new DomainError("Tiene stock reservado: liberá la reserva desde la receta (\"Liberar reserva\").");
    }
    await descartarPreparacionEnTx(tx, session, input.preparacionId, input.motivo);

    return {
      output: { id: input.preparacionId },
      audit: {
        entidadId: input.preparacionId,
        motivo: input.motivo,
        valorNuevo: { estado: "DESCARTADA" },
      },
    };
  },
});

export async function descartarPreparacionEnTx(
  tx: Prisma.TransactionClient,
  session: AuthenticatedSession,
  preparacionId: string,
  motivo: string,
): Promise<{ reservasLiberadas: number }> {
  const locked = await lockPreparacionParaAccion(tx, session.tenantId, preparacionId);
  if (!locked) throw new NotFoundError("Preparación no encontrada.");

  const preparacion = await getPreparacionParaAccion(tx, session.tenantId, preparacionId);
  if (!preparacion) throw new NotFoundError("Preparación no encontrada.");

  if (preparacion.estado !== "INICIADA") {
    throw new DomainError(`Solo se puede descartar una preparación INICIADA (estado actual: ${preparacion.estado}).`);
  }

  const reservasLiberadas = await deleteReservasDePreparacion(tx, session.tenantId, preparacionId);
  await updatePreparacionDescartada(tx, session.tenantId, preparacionId, {
    motivoDescarte: motivo,
    descartadaPorId: session.usuario.id,
  });
  return { reservasLiberadas };
}

export async function descartarPreparacion(input: DescartarPreparacionInput): Promise<{ id: string }> {
  return descartarPreparacionCommand.execute(input);
}
