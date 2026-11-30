/**
 * Soft-deletes a droga (`fecha_baja`, never deleted per INV-F03); a DB trigger removes its vigente synonyms in the
 * same transaction (openspec/specs/sinonimos-droga/spec.md), and reactivation does not restore them. Locks the row
 * first before reading state to prevent concurrent-baja races.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { nonEmptyString, uuid } from "@/shared/validation";
import { cambiarBajaDroga, getDrogaParaAccion, lockDrogaParaAccion } from "../infrastructure/droga-repository";

const darDeBajaDrogaInput = z.object({
  id: uuid,
  motivo: nonEmptyString,
});

export type DarDeBajaDrogaInput = z.infer<typeof darDeBajaDrogaInput>;

export const darDeBajaDrogaCommand = defineCommand({
  name: "drogas.baja",
  permiso: "drogas.baja",
  input: darDeBajaDrogaInput,
  audit: { entidad: "droga", accion: "BAJA" },
  handler: async ({ tx, session, input }) => {
    const locked = await lockDrogaParaAccion(tx, session.tenantId, input.id);
    if (!locked) throw new NotFoundError("Droga no encontrada.");

    const actual = await getDrogaParaAccion(tx, session.tenantId, input.id);
    if (!actual) throw new NotFoundError("Droga no encontrada.");
    if (actual.fechaBaja !== null) {
      throw new DomainError("Esta droga ya está dada de baja.");
    }

    const now = new Date();
    await cambiarBajaDroga(tx, { tenantId: session.tenantId, id: input.id, fechaBaja: now, motivoBaja: input.motivo });

    return {
      output: { id: input.id },
      audit: {
        entidadId: input.id,
        motivo: input.motivo,
        valorAnterior: { fechaBaja: null },
        valorNuevo: { fechaBaja: now.toISOString(), motivoBaja: input.motivo },
      },
    };
  },
});

export async function darDeBajaDroga(input: DarDeBajaDrogaInput): Promise<{ id: string }> {
  return darDeBajaDrogaCommand.execute(input);
}
