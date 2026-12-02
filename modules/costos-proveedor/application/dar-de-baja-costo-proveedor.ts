/**
 * R11, R23 (openspec/specs/costos-proveedor/spec.md): locks the row first to prevent double-close;
 * `costo_proveedor.motivo` is immutable so the baja's motivo lives only in the `BAJA` audit record.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { nonEmptyString, uuid } from "@/shared/validation";
import {
  ahoraServidor,
  cerrarVigente,
  lockCostoPorId,
} from "../infrastructure/costo-proveedor-repository";
import {
  getDrogasParaCosto,
  getProveedorParaCosto,
  getUnidadesParaCosto,
} from "../infrastructure/referencias-repository";

const darDeBajaCostoProveedorInput = z.object({
  costoProveedorId: uuid,
  motivo: nonEmptyString,
});

export type DarDeBajaCostoProveedorInput = z.input<typeof darDeBajaCostoProveedorInput>;

export const darDeBajaCostoProveedorCommand = defineCommand({
  name: "costos-proveedor.baja",
  permiso: "costos.proveedor.gestionar",
  input: darDeBajaCostoProveedorInput,
  audit: { entidad: "costo_proveedor", accion: "BAJA" },
  handler: async ({ tx, session, input }) => {
    const costo = await lockCostoPorId(tx, session.tenantId, input.costoProveedorId);
    if (!costo) throw new NotFoundError("Costo de proveedor no encontrado.");
    if (costo.vigenteHasta !== null) {
      throw new DomainError("Este costo ya no está vigente: se reemplazó o se dio de baja mientras lo mirabas. Volvé a cargar la página.");
    }

    const drogas = await getDrogasParaCosto(tx, session.tenantId, [costo.drogaId]);
    const proveedor = await getProveedorParaCosto(tx, session.tenantId, costo.proveedorId);
    const unidades = await getUnidadesParaCosto(tx, [costo.unidadPrecioId]);

    const ahora = await ahoraServidor(tx);
    await cerrarVigente(tx, session.tenantId, costo.id, ahora);

    return {
      output: { id: costo.id },
      audit: {
        entidadId: costo.id,
        motivo: input.motivo,
        valorAnterior: {
          droga: drogas.get(costo.drogaId)?.nombre ?? null,
          proveedor: proveedor?.razonSocial ?? null,
          precioInformado: costo.precioInformado,
          unidadPrecio: unidades.get(costo.unidadPrecioId)?.simbolo ?? null,
          costoUnitario: costo.costoUnitario,
          fechaPrecio: costo.fechaPrecio,
          vigenteHasta: null,
        },
        valorNuevo: { vigenteHasta: ahora.toISOString() },
      },
    };
  },
});

export async function darDeBajaCostoProveedor(input: DarDeBajaCostoProveedorInput): Promise<{ id: string }> {
  return darDeBajaCostoProveedorCommand.execute(input);
}
