/**
 * Soft-deletes a proveedor (the DB `forbid_delete` trigger blocks physical deletes).
 * Locks the row before reading so concurrent bajas serialize instead of both writing a false "vigente" audit trail.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { nonEmptyString, uuid } from "@/shared/validation";
import { cambiarBajaProveedor, getProveedorParaAccion, lockProveedorParaAccion } from "../infrastructure/proveedor-repository";

const darDeBajaProveedorInput = z.object({
  id: uuid,
  motivo: nonEmptyString,
});

export type DarDeBajaProveedorInput = z.infer<typeof darDeBajaProveedorInput>;

export const darDeBajaProveedorCommand = defineCommand({
  name: "proveedores.baja",
  permiso: "proveedores.gestionar",
  input: darDeBajaProveedorInput,
  audit: { entidad: "proveedor", accion: "BAJA" },
  handler: async ({ tx, session, input }) => {
    const locked = await lockProveedorParaAccion(tx, session.tenantId, input.id);
    if (!locked) throw new NotFoundError("Proveedor no encontrado.");

    const actual = await getProveedorParaAccion(tx, session.tenantId, input.id);
    if (!actual) throw new NotFoundError("Proveedor no encontrado.");
    if (actual.fechaBaja !== null) {
      throw new DomainError("Este proveedor ya está dado de baja.");
    }

    const now = new Date();
    await cambiarBajaProveedor(tx, { tenantId: session.tenantId, id: input.id, fechaBaja: now, motivoBaja: input.motivo });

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

export async function darDeBajaProveedor(input: DarDeBajaProveedorInput): Promise<{ id: string }> {
  return darDeBajaProveedorCommand.execute(input);
}
