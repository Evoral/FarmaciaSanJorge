/**
 * Global catalog (`fsj.unidad_medida` has no `tenant_id`).
 * `INV-M02` partial unique index rejects a second base unit for the same magnitude.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { ValidationError } from "@/shared/errors";
import { nonEmptyString, positiveDecimalString } from "@/shared/validation";
import { TIPOS_MAGNITUD, esBaseValido } from "../domain/unidad";
import { existeCodigo, insertUnidad } from "../infrastructure/unidad-repository";

export const crearUnidadInput = z.object({
  codigo: nonEmptyString.toUpperCase(),
  nombre: nonEmptyString,
  simbolo: nonEmptyString,
  tipoMagnitud: z.enum(TIPOS_MAGNITUD),
  factorABase: positiveDecimalString,
  esBase: z.boolean().default(false),
});

/** Pre-parse shape (`factorABase` is a raw FormData `string`, whereas `crearUnidadInput` transforms it to `Decimal`). */
export interface CrearUnidadInput {
  codigo: string;
  nombre: string;
  simbolo: string;
  tipoMagnitud: string;
  factorABase: string;
  esBase?: boolean;
}

export const crearUnidadCommand = defineCommand({
  name: "unidades.crear",
  permiso: "unidades.crear",
  input: crearUnidadInput,
  audit: { entidad: "unidad_medida", accion: TipoAccion.CREAR },
  handler: async ({ tx, input }) => {
    if (!esBaseValido(input.esBase, input.factorABase)) {
      throw new ValidationError("Una unidad base debe tener factor 1.");
    }
    if (await existeCodigo(tx, input.codigo)) {
      throw new ValidationError("Ya existe una unidad con ese código.");
    }

    const nueva = await insertUnidad(tx, {
      codigo: input.codigo,
      nombre: input.nombre,
      simbolo: input.simbolo,
      tipoMagnitud: input.tipoMagnitud,
      factorABase: input.factorABase.toString(),
      esBase: input.esBase,
    });

    return {
      output: { id: nueva.id },
      audit: {
        entidadId: nueva.id,
        valorNuevo: {
          codigo: input.codigo,
          nombre: input.nombre,
          simbolo: input.simbolo,
          tipoMagnitud: input.tipoMagnitud,
          factorABase: input.factorABase.toString(),
          esBase: input.esBase,
        },
      },
    };
  },
});

export async function crearUnidad(input: CrearUnidadInput): Promise<{ id: string }> {
  return crearUnidadCommand.execute(input);
}
