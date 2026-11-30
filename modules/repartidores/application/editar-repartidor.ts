/**
 * Hoja de envíos shows current repartidor data, not a snapshot (openspec/specs/envios-repartidores/spec.md).
 * Locks row before reading so concurrent edits/estado changes serialize.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { NotFoundError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { repartidorDatosShape } from "../domain/repartidor";
import { getRepartidor, lockRepartidor, updateRepartidorDatos } from "../infrastructure/repartidor-repository";

export const editarRepartidorInput = z.object({ id: uuid, ...repartidorDatosShape }).strict();

export interface EditarRepartidorInput {
  id: string;
  nombre: string;
  apellido: string;
  telefono: string;
}

export const REPARTIDOR_NO_ENCONTRADO_MESSAGE = "Repartidor no encontrado.";

export const editarRepartidorCommand = defineCommand({
  name: "repartidores.editar",
  permiso: "repartidores.gestionar",
  input: editarRepartidorInput,
  audit: { entidad: "repartidor", accion: "MODIFICAR" },
  handler: async ({ tx, session, input }) => {
    if (!(await lockRepartidor(tx, session.tenantId, input.id))) throw new NotFoundError(REPARTIDOR_NO_ENCONTRADO_MESSAGE);

    const actual = await getRepartidor(tx, session.tenantId, input.id);
    if (!actual) throw new NotFoundError(REPARTIDOR_NO_ENCONTRADO_MESSAGE);

    const nuevoValor = { nombre: input.nombre, apellido: input.apellido, telefono: input.telefono };
    await updateRepartidorDatos(tx, session.tenantId, input.id, nuevoValor);

    return {
      output: { id: input.id },
      audit: {
        entidadId: input.id,
        valorAnterior: { nombre: actual.nombre, apellido: actual.apellido, telefono: actual.telefono },
        valorNuevo: nuevoValor,
      },
    };
  },
});

export async function editarRepartidor(input: EditarRepartidorInput): Promise<{ id: string }> {
  return editarRepartidorCommand.execute(input);
}
