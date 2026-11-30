/**
 * Reactivates a soft-deleted droga (INV-G01). Rejects if its name was taken by another vigente droga or synonym while
 * de baja (openspec/specs/sinonimos-droga/spec.md); its own removed synonyms are not restored. Locks the row before
 * reading state.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { nonEmptyString, uuid } from "@/shared/validation";
import { mensajeConflictoNombre } from "../domain/sinonimo";
import { cambiarBajaDroga, existeNombreVigente, getDrogaParaAccion, lockDrogaParaAccion } from "../infrastructure/droga-repository";

const reactivarDrogaInput = z.object({
  id: uuid,
  motivo: nonEmptyString,
});

export type ReactivarDrogaInput = z.infer<typeof reactivarDrogaInput>;

export const reactivarDrogaCommand = defineCommand({
  name: "drogas.reactivar",
  permiso: "drogas.reactivar",
  input: reactivarDrogaInput,
  audit: { entidad: "droga", accion: "REACTIVAR" },
  handler: async ({ tx, session, input }) => {
    const locked = await lockDrogaParaAccion(tx, session.tenantId, input.id);
    if (!locked) throw new NotFoundError("Droga no encontrada.");

    const actual = await getDrogaParaAccion(tx, session.tenantId, input.id);
    if (!actual) throw new NotFoundError("Droga no encontrada.");
    if (actual.fechaBaja === null) {
      throw new DomainError("Esta droga no está dada de baja.");
    }

    const conflicto = await existeNombreVigente(tx, session.tenantId, actual.nombre, actual.id);
    if (conflicto) throw new DomainError(`No se puede reactivar: ${mensajeConflictoNombre(conflicto, actual.id)} Liberá ese nombre (renombrando la otra droga o quitando el sinónimo) y volvé a intentarlo.`);

    await cambiarBajaDroga(tx, { tenantId: session.tenantId, id: input.id, fechaBaja: null, motivoBaja: null });

    return {
      output: { id: input.id },
      audit: {
        entidadId: input.id,
        motivo: input.motivo,
        valorAnterior: { fechaBaja: actual.fechaBaja.toISOString(), motivoBaja: actual.motivoBaja },
        valorNuevo: { fechaBaja: null, motivoBaja: null },
      },
    };
  },
});

export async function reactivarDroga(input: ReactivarDrogaInput): Promise<{ id: string }> {
  return reactivarDrogaCommand.execute(input);
}
