/**
 * Locks the row before reading its current state so concurrent edits, bajas, or
 * reactivations serialize instead of racing on a stale snapshot.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { ConflictError, NotFoundError, ValidationError } from "@/shared/errors";
import { nonEmptyString, uuid } from "@/shared/validation";
import { cuitString } from "../domain/proveedor";
import { existeCuit, getProveedorParaAccion, lockProveedorParaAccion, updateProveedorDatos } from "../infrastructure/proveedor-repository";

const editarProveedorInput = z.object({
  id: uuid,
  razonSocial: nonEmptyString,
  cuit: cuitString,
  version: z.object({
    razonSocial: z.string(),
    cuit: z.string(),
  }),
});

export type EditarProveedorInput = z.infer<typeof editarProveedorInput>;

export const CONCURRENCY_MESSAGE = "El proveedor fue modificado por otra persona, recargá.";

export const editarProveedorCommand = defineCommand({
  name: "proveedores.editar",
  permiso: "proveedores.gestionar",
  input: editarProveedorInput,
  audit: { entidad: "proveedor", accion: "MODIFICAR" },
  handler: async ({ tx, session, input }) => {
    const locked = await lockProveedorParaAccion(tx, session.tenantId, input.id);
    if (!locked) throw new NotFoundError("Proveedor no encontrado.");

    const actual = await getProveedorParaAccion(tx, session.tenantId, input.id);
    if (!actual) throw new NotFoundError("Proveedor no encontrado.");

    // Rejects concurrent bajas that occurred while the edit form was open.
    if (actual.fechaBaja !== null) {
      throw new ConflictError(CONCURRENCY_MESSAGE);
    }

    if (actual.razonSocial !== input.version.razonSocial || actual.cuit !== input.version.cuit) {
      throw new ConflictError(CONCURRENCY_MESSAGE);
    }

    if (input.cuit !== actual.cuit && (await existeCuit(tx, session.tenantId, input.cuit, input.id))) {
      throw new ValidationError("Ya existe un proveedor con ese CUIT.");
    }

    const updated = await updateProveedorDatos(
      tx,
      session.tenantId,
      { id: input.id, razonSocial: input.razonSocial, cuit: input.cuit },
      { razonSocial: actual.razonSocial, cuit: actual.cuit },
    );
    if (!updated) throw new ConflictError(CONCURRENCY_MESSAGE);

    return {
      output: { id: input.id },
      audit: {
        entidadId: input.id,
        valorAnterior: { razonSocial: actual.razonSocial, cuit: actual.cuit },
        valorNuevo: { razonSocial: input.razonSocial, cuit: input.cuit },
      },
    };
  },
});

export async function editarProveedor(input: EditarProveedorInput): Promise<{ id: string }> {
  return editarProveedorCommand.execute(input);
}
