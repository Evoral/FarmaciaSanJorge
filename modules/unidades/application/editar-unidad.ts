/**
 * `esBase` is immutable after creation (avoids `INV-M02` partial-index races).
 * Once `usada`, `tipoMagnitud` and `factorABase` are immutable (`INV-M04`) and omitted from the UPDATE; optimistic concurrency uses submitted values as version.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { ConflictError, NotFoundError, ValidationError } from "@/shared/errors";
import { nonEmptyString, positiveDecimalString } from "@/shared/validation";
import { TIPOS_MAGNITUD } from "../domain/unidad";
import { existeCodigo, getUnidadParaAccion, lockUnidadParaAccion, updateUnidadDatos } from "../infrastructure/unidad-repository";

const editarUnidadInput = z.object({
  id: z.string().uuid(),
  codigo: nonEmptyString.toUpperCase(),
  nombre: nonEmptyString,
  simbolo: nonEmptyString,
  tipoMagnitud: z.enum(TIPOS_MAGNITUD),
  factorABase: positiveDecimalString,
  version: z.object({
    codigo: z.string(),
    nombre: z.string(),
    simbolo: z.string(),
    tipoMagnitud: z.enum(TIPOS_MAGNITUD),
    factorABase: z.string(),
  }),
});

/** Pre-parse shape (`factorABase` is a raw FormData `string`, whereas `editarUnidadInput` transforms it to `Decimal`). */
export interface EditarUnidadInput {
  id: string;
  codigo: string;
  nombre: string;
  simbolo: string;
  tipoMagnitud: string;
  factorABase: string;
  version: { codigo: string; nombre: string; simbolo: string; tipoMagnitud: string; factorABase: string };
}

export const CONCURRENCY_MESSAGE = "La unidad fue modificada por otra persona, recargá.";

export const editarUnidadCommand = defineCommand({
  name: "unidades.editar",
  permiso: "unidades.editar",
  input: editarUnidadInput,
  audit: { entidad: "unidad_medida", accion: "MODIFICAR" },
  handler: async ({ tx, input }) => {
    const locked = await lockUnidadParaAccion(tx, input.id);
    if (!locked) throw new NotFoundError("Unidad de medida no encontrada.");

    const actual = await getUnidadParaAccion(tx, input.id);
    if (!actual) throw new NotFoundError("Unidad de medida no encontrada.");

    // Concurrent baja after form load is a conflict.
    if (actual.fechaBaja !== null) {
      throw new ConflictError(CONCURRENCY_MESSAGE);
    }

    if (
      actual.codigo !== input.version.codigo ||
      actual.nombre !== input.version.nombre ||
      actual.simbolo !== input.version.simbolo ||
      actual.tipoMagnitud !== input.version.tipoMagnitud ||
      actual.factorABase !== input.version.factorABase
    ) {
      throw new ConflictError(CONCURRENCY_MESSAGE);
    }

    if (input.codigo !== actual.codigo && (await existeCodigo(tx, input.codigo, input.id))) {
      throw new ValidationError("Ya existe una unidad con ese código.");
    }

    // INV-M04: omit classification fields once used rather than relying solely on the DB trigger.
    const puedeCambiarClasificacion = !actual.usada;
    if (!puedeCambiarClasificacion && (input.tipoMagnitud !== actual.tipoMagnitud || !input.factorABase.equals(actual.factorABase))) {
      throw new ValidationError("La magnitud y el factor no se pueden modificar: esta unidad ya fue usada.");
    }

    const updated = await updateUnidadDatos(
      tx,
      {
        id: input.id,
        codigo: input.codigo,
        nombre: input.nombre,
        simbolo: input.simbolo,
        ...(puedeCambiarClasificacion ? { tipoMagnitud: input.tipoMagnitud, factorABase: input.factorABase.toString() } : {}),
      },
      {
        codigo: actual.codigo,
        nombre: actual.nombre,
        simbolo: actual.simbolo,
        tipoMagnitud: actual.tipoMagnitud,
        factorABase: actual.factorABase,
      },
    );
    if (!updated) throw new ConflictError(CONCURRENCY_MESSAGE);

    return {
      output: { id: input.id },
      audit: {
        entidadId: input.id,
        valorAnterior: { codigo: actual.codigo, nombre: actual.nombre, simbolo: actual.simbolo, tipoMagnitud: actual.tipoMagnitud, factorABase: actual.factorABase },
        valorNuevo: {
          codigo: input.codigo,
          nombre: input.nombre,
          simbolo: input.simbolo,
          tipoMagnitud: puedeCambiarClasificacion ? input.tipoMagnitud : actual.tipoMagnitud,
          factorABase: puedeCambiarClasificacion ? input.factorABase.toString() : actual.factorABase,
        },
      },
    };
  },
});

export async function editarUnidad(input: EditarUnidadInput): Promise<{ id: string }> {
  return editarUnidadCommand.execute(input);
}
