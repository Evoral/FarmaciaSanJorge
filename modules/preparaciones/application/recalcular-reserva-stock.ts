/**
 * Re-plans and replaces a preparación's stock reservas in one transaction (openspec/specs/reserva-stock-preparacion/spec.md R1b).
 * Lock order (R23): `preparación -> partidas` (including excipiente and insumos candidates).
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { dec } from "@/shared/decimal";
import { uuid } from "@/shared/validation";
import { evaluarFichaDeItemEnTx } from "@/modules/elaboracion/application/estado-ficha";
import {
  comoErrorDeDominio,
  lineaEntradaInput,
  pesadaAutorizadaPorIdInput,
  type CoFirmaPesadaInput,
  type LineaEntrada,
  type LineaEntradaInput,
} from "./confirmar-preparacion";
import { planificarConsumoEnTx } from "./planificar-consumo";
import { pesadasDelPlan, reservasDelPlan, resumenDelPlan } from "./reservar-stock-preparacion";
import { guardarReservaExcipienteEnTx, partidasCandidatasExcipienteEnTx, replanificarExcipienteEnTx } from "./excipiente-preparacion";
import { guardarReservaInsumosEnTx, partidasCandidatasInsumosEnTx, replanificarInsumosEnTx } from "./insumos-preparacion";
import { autorizacionDePesadaReal } from "./co-firma-pesada-real";
import { getPreparacionParaAccion, jornadaActualTenant, lockPreparacionParaAccion } from "../infrastructure/preparacion-repository";
import {
  deleteReservasDePreparacion,
  insertReservas,
  listReservasDePreparacion,
  type ReservaDePreparacion,
} from "../infrastructure/reserva-repository";

const recalcularReservaStockInput = z.object({
  preparacionId: uuid,
  lineas: z.array(lineaEntradaInput).default([]),
  pesadaAutorizadaPorId: pesadaAutorizadaPorIdInput,
});

export interface RecalcularReservaStockInput extends CoFirmaPesadaInput {
  preparacionId: string;
  lineas?: LineaEntradaInput[];
}

export function entradasDeReserva(reservas: readonly ReservaDePreparacion[], enviadas: readonly LineaEntrada[] = []): LineaEntrada[] {
  const porLinea = new Map<string, LineaEntrada>();
  for (const r of reservas) {
    const actual = porLinea.get(r.lineaPesajeId);
    const partidaIds = dec(r.cantidad).greaterThan(0) ? [...(actual?.partidaIds ?? []), r.partidaId] : actual?.partidaIds;
    porLinea.set(r.lineaPesajeId, {
      lineaPesajeId: r.lineaPesajeId,
      cantidadManual: actual?.cantidadManual ?? (r.cantidadManual ? dec(r.cantidadManual) : undefined),
      equivalenciaManual: actual?.equivalenciaManual ?? r.equivalenciaManual,
      motivoAperturaAdicional: actual?.motivoAperturaAdicional ?? r.motivoAperturaAdicional ?? undefined,
      partidaIds,
      cantidadReal: actual?.cantidadReal ?? (r.cantidadReal ? dec(r.cantidadReal) : undefined),
    });
  }
  for (const e of enviadas) {
    const actual = porLinea.get(e.lineaPesajeId);
    const equivalenciaManual = e.equivalenciaManual ?? actual?.equivalenciaManual;
    porLinea.set(e.lineaPesajeId, {
      lineaPesajeId: e.lineaPesajeId,
      // Switching back from equivalenciaManual to computed clears the old cantidadManual.
      cantidadManual: e.equivalenciaManual === false ? undefined : (e.cantidadManual ?? actual?.cantidadManual),
      equivalenciaManual,
      motivoAperturaAdicional: e.motivoAperturaAdicional ?? actual?.motivoAperturaAdicional,
      partidaIds: e.partidaIds && e.partidaIds.length > 0 ? e.partidaIds : actual?.partidaIds,
      cantidadReal: e.cantidadReal ?? actual?.cantidadReal,
    });
  }
  return [...porLinea.values()];
}

/** Keeps a stored DT co-firma (openspec/specs/pesada-real/spec.md) only while `cantidadReal` matches what the DT authorized. */
export function autorizacionesDeReserva(reservas: readonly ReservaDePreparacion[], entradas: readonly LineaEntrada[]): Map<string, string> {
  const autorizaciones = new Map<string, string>();
  for (const r of reservas) {
    if (!r.pesadaAutorizadaPorId || !r.cantidadReal) continue;
    const real = entradas.find((e) => e.lineaPesajeId === r.lineaPesajeId)?.cantidadReal;
    if (real && dec(real).equals(dec(r.cantidadReal))) autorizaciones.set(r.lineaPesajeId, r.pesadaAutorizadaPorId);
  }
  return autorizaciones;
}

export const recalcularReservaStockCommand = defineCommand({
  name: "preparaciones.recalcularReserva",
  permiso: "preparaciones.confirmar",
  input: recalcularReservaStockInput,
  audit: { entidad: "preparacion", accion: TipoAccion.MODIFICAR },
  handler: async ({ tx, session, input }) => {
    try {
      if (!(await lockPreparacionParaAccion(tx, session.tenantId, input.preparacionId))) {
        throw new NotFoundError("Preparación no encontrada.");
      }
      const preparacion = await getPreparacionParaAccion(tx, session.tenantId, input.preparacionId);
      if (!preparacion) throw new NotFoundError("Preparación no encontrada.");
      if (preparacion.estado !== "INICIADA") {
        throw new DomainError(`Esta preparación ya no está INICIADA (estado actual: ${preparacion.estado}): su reserva no se puede recalcular.`);
      }
      const anteriores = await listReservasDePreparacion(tx, session.tenantId, input.preparacionId);
      if (anteriores.length === 0) {
        throw new DomainError("Esta preparación no tiene stock reservado.");
      }

      const ficha = await evaluarFichaDeItemEnTx(tx, session.tenantId, preparacion.itemRecetaId, preparacion.fichaTecnicaId);
      if (!ficha.vigente) {
        throw new DomainError(
          "La ficha técnica de esta reserva ya no está vigente: liberá la reserva, generá la ficha técnica de nuevo y volvé a marcar el ítem como preparado.",
        );
      }

      const jornada = await jornadaActualTenant(tx, session.tenantId);
      const entradas = entradasDeReserva(anteriores, input.lineas);
      const plan = await planificarConsumoEnTx(tx, session.tenantId, {
        partidasAdicionales: [
          ...(await partidasCandidatasExcipienteEnTx(tx, session.tenantId, { preparacionId: input.preparacionId })),
          ...(await partidasCandidatasInsumosEnTx(tx, session.tenantId, { preparacionId: input.preparacionId })),
        ],
        preparacionId: input.preparacionId,
        fichaTecnicaId: preparacion.fichaTecnicaId,
        seleccion: { modo: "automatica", entradas, pesadaAutorizadaPorId: input.pesadaAutorizadaPorId, autorizacionesPorLinea: autorizacionesDeReserva(anteriores, entradas) },
        jornada,
      });

      // Re-plan excipiente and insumos before deleting existing reservas.
      const excipiente = await replanificarExcipienteEnTx(tx, session, {
        preparacionId: input.preparacionId,
        jornada,
        ajuste: { fichaTecnicaId: preparacion.fichaTecnicaId, reservasNuevas: reservasDelPlan(plan) },
      });
      const insumos = await replanificarInsumosEnTx(tx, session, { preparacionId: input.preparacionId, jornada });
      await deleteReservasDePreparacion(tx, session.tenantId, input.preparacionId);
      await insertReservas(tx, { tenantId: session.tenantId, preparacionId: input.preparacionId, reservadaPorId: session.usuario.id, reservas: reservasDelPlan(plan) });
      await guardarReservaExcipienteEnTx(tx, session, input.preparacionId, excipiente);
      await guardarReservaInsumosEnTx(tx, session, input.preparacionId, insumos);

      return {
        output: { id: input.preparacionId },
        audit: {
          entidadId: input.preparacionId,
          valorAnterior: {
            reservaStock: anteriores
              .filter((r) => r.cantidad !== "0")
              .map((r) => ({ lineaPesajeId: r.lineaPesajeId, partidaId: r.partidaId, cantidad: r.cantidad })),
          },
          valorNuevo: { reservaStock: resumenDelPlan(plan), ...pesadasDelPlan(plan), ...(excipiente ? { excipiente } : {}), ...(insumos.length > 0 ? { insumos } : {}) },
        },
      };
    } catch (e) {
      throw comoErrorDeDominio(e);
    }
  },
});

export async function recalcularReservaStock(input: RecalcularReservaStockInput): Promise<{ id: string }> {
  const { dtUsuarioId, dtPassword, ...resto } = input;
  const pesadaAutorizadaPorId = await autorizacionDePesadaReal({ dtUsuarioId, dtPassword });
  return recalcularReservaStockCommand.execute({ ...resto, pesadaAutorizadaPorId });
}
