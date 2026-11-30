/** Reuses `unidades.baja` (no separate reactivar permiso); locks the row before reading to prevent concurrent races. */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { nonEmptyString, uuid } from "@/shared/validation";
import { cambiarBajaUnidad, getUnidadParaAccion, lockUnidadParaAccion } from "../infrastructure/unidad-repository";

const reactivarUnidadInput = z.object({
  id: uuid,
  motivo: nonEmptyString,
});

export type ReactivarUnidadInput = z.infer<typeof reactivarUnidadInput>;

export const reactivarUnidadCommand = defineCommand({
  name: "unidades.reactivar",
  permiso: "unidades.baja",
  input: reactivarUnidadInput,
  audit: { entidad: "unidad_medida", accion: "REACTIVAR" },
  handler: async ({ tx, input }) => {
    const locked = await lockUnidadParaAccion(tx, input.id);
    if (!locked) throw new NotFoundError("Unidad de medida no encontrada.");

    const actual = await getUnidadParaAccion(tx, input.id);
    if (!actual) throw new NotFoundError("Unidad de medida no encontrada.");
    if (actual.fechaBaja === null) {
      throw new DomainError("Esta unidad no está dada de baja.");
    }

    await cambiarBajaUnidad(tx, { id: input.id, fechaBaja: null, motivoBaja: null });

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

export async function reactivarUnidad(input: ReactivarUnidadInput): Promise<{ id: string }> {
  return reactivarUnidadCommand.execute(input);
}
