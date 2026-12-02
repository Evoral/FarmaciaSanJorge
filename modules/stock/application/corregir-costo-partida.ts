/**
 * `costo_unitario` is not referenced by any historical snapshot; lock-before-read
 * plus optimistic `updateMany` keyed on the old value prevents concurrent races.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { ConflictError, NotFoundError, ValidationError } from "@/shared/errors";
import { dec } from "@/shared/decimal";
import { uuid, nonEmptyString } from "@/shared/validation";
import { nonNegativeDecimalString } from "../domain/partida";
import {
  lockPartidaParaAccion,
  getPartidaParaAccion,
  updateCostoPartida,
} from "../infrastructure/partida-repository";
import {
  getDrogaParaIngreso,
  getUnidadesParaConversion,
  convertirUnidad,
} from "../infrastructure/referencias-repository";

const corregirCostoPartidaInput = z.object({
  id: uuid,
  costoUnitarioNuevo: nonNegativeDecimalString,
  unidadId: uuid.optional(),
  motivo: nonEmptyString,
});

export interface CorregirCostoPartidaInput {
  id: string;
  costoUnitarioNuevo: string;
  unidadId?: string;
  motivo: string;
}

export const corregirCostoPartidaCommand = defineCommand({
  name: "stock.partida.costo.corregir",
  permiso: "stock.partida.costo.corregir",
  input: corregirCostoPartidaInput,
  audit: { entidad: "partida", accion: TipoAccion.MODIFICAR },
  handler: async ({ tx, session, input }) => {
    const locked = await lockPartidaParaAccion(tx, session.tenantId, input.id);
    if (!locked) throw new NotFoundError("Partida no encontrada.");

    const partida = await getPartidaParaAccion(tx, session.tenantId, input.id);
    if (!partida) throw new NotFoundError("Partida no encontrada.");

    const droga = await getDrogaParaIngreso(tx, session.tenantId, partida.drogaId);
    if (!droga) throw new NotFoundError("Droga no encontrada.");

    const costoIngresado = input.costoUnitarioNuevo.toString();
    let costoNuevo = costoIngresado;
    let ingresado: { costoIngresado: string; unidadIngresada: string } | null = null;
    if (input.unidadId && input.unidadId !== droga.unidadBaseId) {
      const unidades = await getUnidadesParaConversion(tx, [input.unidadId, droga.unidadBaseId]);
      const unidad = unidades.get(input.unidadId);
      const unidadBase = unidades.get(droga.unidadBaseId);
      if (!unidad || unidad.fechaBaja !== null) {
        throw new ValidationError("La unidad elegida no existe o está dada de baja.", { fields: ["unidadId"] });
      }
      if (unidadBase && unidad.tipoMagnitud !== unidadBase.tipoMagnitud) {
        throw new ValidationError(
          `La unidad (${unidad.simbolo}) no corresponde a ${droga.nombre}, que se mide en ${unidadBase.simbolo}.`,
          { fields: ["unidadId"] },
        );
      }
      const factor = await convertirUnidad(tx, "1", input.unidadId, droga.unidadBaseId);
      costoNuevo = dec(costoIngresado).dividedBy(factor).toDecimalPlaces(6).toString();
      ingresado = { costoIngresado, unidadIngresada: unidad.simbolo };
    }

    const updated = await updateCostoPartida(tx, {
      tenantId: session.tenantId,
      id: input.id,
      costoUnitarioNuevo: costoNuevo,
      costoUnitarioAnterior: partida.costoUnitario,
    });
    if (!updated) {
      throw new ConflictError("La partida fue modificada por otra operación. Volvé a intentarlo.");
    }

    return {
      output: { id: input.id, costoUnitario: costoNuevo },
      audit: {
        entidadId: input.id,
        valorAnterior: { costoUnitario: partida.costoUnitario },
        valorNuevo: { costoUnitario: costoNuevo, ...(ingresado ?? {}) },
        motivo: input.motivo,
      },
    };
  },
});

export async function corregirCostoPartida(input: CorregirCostoPartidaInput): Promise<{ id: string; costoUnitario: string }> {
  return corregirCostoPartidaCommand.execute(input);
}
