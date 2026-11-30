/**
 * openspec/specs/corregir-potencia-partida/spec.md.
 * Affects only future preparations; past consumptions keep `movimiento_stock.potencia_aplicada`.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { ConflictError, DomainError, NotFoundError, ValidationError } from "@/shared/errors";
import { uuid, nonEmptyString } from "@/shared/validation";
import { interpretarNumero } from "@/shared/decimal/numero-ingresado";
import { Decimal, dec } from "@/shared/decimal";
import {
  actividadDeclaradaString,
  concentracionNoAdmitida,
  MENSAJE_CONCENTRACION_NO_ADMITIDA,
  MENSAJE_POTENCIA_FUERA_DE_RANGO,
  POTENCIA_MAXIMA,
} from "../domain/partida";
import {
  lockPartidaParaAccion,
  getPartidaParaAccion,
  getReservadoEnPreparacion,
  updateActividadPartida,
  updatePotenciaPartida,
} from "../infrastructure/partida-repository";

export const corregirPotenciaPartidaInput = z.object({
  id: uuid,
  potenciaDeclaradaNueva: z
    .string()
    .trim()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined || value === null || value === "") return null;
      const numero = interpretarNumero(value);
      if (!numero.ok) {
        ctx.addIssue({ code: "custom", message: numero.mensaje });
        return z.NEVER;
      }
      const parsed = new Decimal(numero.valor);
      if (!parsed.isFinite() || !parsed.greaterThan(0) || parsed.greaterThan(POTENCIA_MAXIMA)) {
        ctx.addIssue({ code: "custom", message: MENSAJE_POTENCIA_FUERA_DE_RANGO });
        return z.NEVER;
      }
      return parsed.equals(100) ? null : parsed.toString();
    }),
  actividadDeclaradaNueva: actividadDeclaradaString.optional(),
  motivo: nonEmptyString,
});

export interface CorregirPotenciaPartidaInput {
  id: string;
  potenciaDeclaradaNueva?: string | null;
  actividadDeclaradaNueva?: string;
  motivo: string;
}

export const corregirPotenciaPartidaCommand = defineCommand({
  name: "stock.partida.potencia.corregir",
  permiso: "stock.partida.potencia.corregir",
  input: corregirPotenciaPartidaInput,
  audit: { entidad: "partida", accion: TipoAccion.MODIFICAR },
  handler: async ({ tx, session, input }) => {
    const locked = await lockPartidaParaAccion(tx, session.tenantId, input.id);
    if (!locked) throw new NotFoundError("Partida no encontrada.");

    const partida = await getPartidaParaAccion(tx, session.tenantId, input.id);
    if (!partida) throw new NotFoundError("Partida no encontrada.");

    const esUi = partida.actividadDeclarada != null;
    const campoObjetivo = esUi ? "actividadDeclaradaNueva" : "potenciaDeclaradaNueva";

    const reservado = await getReservadoEnPreparacion(tx, session.tenantId, input.id);
    if (dec(reservado.cantidad).greaterThan(0)) {
      throw new DomainError(
        esUi
          ? "No se puede corregir la actividad: la partida tiene reservas activas en preparaciones en curso. Confirmá o descartá las preparaciones antes de corregir la actividad."
          : "No se puede corregir la pureza: la partida tiene reservas activas en preparaciones en curso. Confirmá o descartá las preparaciones antes de corregir la pureza.",
        { fields: [campoObjetivo] },
      );
    }

    if (esUi) {
      if (input.potenciaDeclaradaNueva !== null && input.potenciaDeclaradaNueva !== undefined) {
        throw new DomainError("No se puede cambiar una partida en U.I. a gramos (%).", { fields: ["actividadDeclaradaNueva"] });
      }
      if (!input.actividadDeclaradaNueva) {
        throw new DomainError("Ingresá la actividad nueva (U.I./g).", { fields: ["actividadDeclaradaNueva"] });
      }

      const actividadNueva = input.actividadDeclaradaNueva.toString();
      const actividadAnterior = partida.actividadDeclarada!;

      const updated = await updateActividadPartida(tx, {
        tenantId: session.tenantId,
        id: input.id,
        actividadNueva,
        actividadAnterior,
      });
      if (!updated) {
        throw new ConflictError("La partida fue modificada por otra operación. Volvé a intentarlo.");
      }

      return {
        output: { id: input.id, potenciaDeclarada: null as string | null, actividadDeclarada: actividadNueva as string | null },
        audit: {
          entidadId: input.id,
          valorAnterior: { actividadDeclarada: actividadAnterior },
          valorNuevo: { actividadDeclarada: actividadNueva },
          motivo: input.motivo,
        },
      };
    }

    if (input.actividadDeclaradaNueva !== undefined) {
      throw new DomainError("No se puede cambiar una partida en gramos a U.I.", { fields: ["potenciaDeclaradaNueva"] });
    }

    const potenciaNueva = input.potenciaDeclaradaNueva;
    const potenciaAnterior = partida.potenciaDeclarada;
    if (concentracionNoAdmitida(potenciaNueva, partida.admiteConcentracion)) {
      throw new ValidationError(MENSAJE_CONCENTRACION_NO_ADMITIDA, { fields: ["potenciaDeclaradaNueva"] });
    }

    const updated = await updatePotenciaPartida(tx, {
      tenantId: session.tenantId,
      id: input.id,
      potenciaNueva,
      potenciaAnterior,
    });
    if (!updated) {
      throw new ConflictError("La partida fue modificada por otra operación. Volvé a intentarlo.");
    }

    return {
      output: { id: input.id, potenciaDeclarada: potenciaNueva, actividadDeclarada: null as string | null },
      audit: {
        entidadId: input.id,
        valorAnterior: { potenciaDeclarada: potenciaAnterior },
        valorNuevo: { potenciaDeclarada: potenciaNueva },
        motivo: input.motivo,
      },
    };
  },
});

export async function corregirPotenciaPartida(
  input: CorregirPotenciaPartidaInput,
): Promise<{ id: string; potenciaDeclarada: string | null; actividadDeclarada: string | null }> {
  return corregirPotenciaPartidaCommand.execute(input);
}
