/**
 * Registers a loss (`AJUSTE`) on a reserved partida and re-plans the reserva (openspec/specs/reserva-stock-preparacion/spec.md R5/R9/R23).
 * Lock order: `preparación -> receta -> all reserved & candidate partidas` (id-ordered, before `registrarAjusteEnTx`).
 * If re-planning fails due to insufficient stock, the pérdida still persists and `reservaAlcanza` is `false`.
 * DT co-firma is verified first in its own tx (`verificarCoFirmaPerdidaCommand`), then passed to the non-exported command.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { uuid, nonEmptyString, positiveDecimalString } from "@/shared/validation";
import { registrarAjusteEnTx } from "@/modules/stock/application/registrar-ajuste";
import { verificarCoFirmaDtEnTx } from "@/modules/stock/application/verificar-co-firma-dt";
import { MOTIVOS_PERDIDA, type MotivoPerdida } from "../domain/perdida";
import { candidatosAutomaticosEnTx, partidaIdsDeCandidatos, planificarConsumoEnTx } from "./planificar-consumo";
import { autorizacionesDeReserva, entradasDeReserva } from "./recalcular-reserva-stock";
import { reservasDelPlan } from "./reservar-stock-preparacion";
import { guardarReservaExcipienteEnTx, partidasCandidatasExcipienteEnTx, partidasReservadasSinLineaEnTx, replanificarExcipienteEnTx } from "./excipiente-preparacion";
import { guardarReservaInsumosEnTx, partidasCandidatasInsumosEnTx, replanificarInsumosEnTx } from "./insumos-preparacion";
import {
  getPreparacionParaAccion,
  jornadaActualTenant,
  lockPreparacionParaAccion,
  lockRecetaParaTransicion,
} from "../infrastructure/preparacion-repository";
import { getRecetaContextoAsiento } from "../infrastructure/asiento-repository";
import { lockPartidasParaConfirmacion } from "../infrastructure/confirmacion-repository";
import { deleteReservasDePreparacion, insertReservas, listReservasDePreparacion } from "../infrastructure/reserva-repository";

const registrarPerdidaInternalInput = z.object({
  preparacionId: uuid,
  partidaId: uuid,
  cantidad: positiveDecimalString,
  motivoAjuste: z.enum(MOTIVOS_PERDIDA),
  observacion: nonEmptyString.optional(),
  /** Set ONLY by `registrarPerdidaReserva` from co-firma verification — never from client input. */
  autorizadoPorId: uuid,
});

export interface RegistrarPerdidaReservaInput {
  preparacionId: string;
  partidaId: string;
  cantidad: string;
  motivoAjuste: MotivoPerdida;
  observacion?: string;
  dtUsuarioId: string;
  dtPassword: string;
}

export interface PerdidaRegistrada {
  id: string;
  reservaAlcanza: boolean;
}

/** Module-local DT co-firma command under `preparaciones.confirmar`. */
export const verificarCoFirmaPerdidaCommand = defineCommand({
  name: "preparaciones.perdida.verificarCoFirmaDt",
  permiso: "preparaciones.confirmar",
  input: z.object({ dtUsuarioId: uuid, password: z.string().min(1) }),
  audit: { skip: true, reason: "Audits CONDITIONALLY (failed attempts only) inside verificarCoFirmaDtEnTx -- see modules/stock/application/verificar-co-firma-dt.ts." },
  handler: async ({ tx, session, input }) => ({ output: await verificarCoFirmaDtEnTx(tx, session, input) }),
});

/** Not exported: only reachable via `registrarPerdidaReserva` after DT verification. */
const registrarPerdidaInternalCommand = defineCommand({
  name: "preparaciones.registrarPerdida",
  permiso: "preparaciones.confirmar",
  input: registrarPerdidaInternalInput,
  audit: { entidad: "movimiento_stock", accion: TipoAccion.CREAR },
  handler: async ({ tx, session, input }) => {
    if (!(await lockPreparacionParaAccion(tx, session.tenantId, input.preparacionId))) {
      throw new NotFoundError("Preparación no encontrada.");
    }
    const preparacion = await getPreparacionParaAccion(tx, session.tenantId, input.preparacionId);
    if (!preparacion) throw new NotFoundError("Preparación no encontrada.");
    if (preparacion.estado !== "INICIADA") {
      throw new DomainError(`Esta preparación ya no está INICIADA (estado actual: ${preparacion.estado}).`);
    }
    const contexto = await getRecetaContextoAsiento(tx, session.tenantId, preparacion.itemRecetaId);
    if (contexto) await lockRecetaParaTransicion(tx, session.tenantId, contexto.recetaId);

    const reservas = await listReservasDePreparacion(tx, session.tenantId, input.preparacionId);
    if (reservas.length === 0) throw new DomainError("Esta preparación no tiene stock reservado.");
    const partidasExcipiente = [
      ...(await partidasReservadasSinLineaEnTx(tx, session.tenantId, input.preparacionId)),
      ...(await partidasCandidatasExcipienteEnTx(tx, session.tenantId, { preparacionId: input.preparacionId })),
      ...(await partidasCandidatasInsumosEnTx(tx, session.tenantId, { preparacionId: input.preparacionId })),
    ];
    // Lock all partidas touched by the ajuste or re-plan in one id-ordered statement.
    const jornada = await jornadaActualTenant(tx, session.tenantId);
    const candidatos = await candidatosAutomaticosEnTx(tx, session.tenantId, { preparacionId: input.preparacionId, fichaTecnicaId: preparacion.fichaTecnicaId, jornada });
    await lockPartidasParaConfirmacion(tx, session.tenantId, [...new Set([...reservas.map((r) => r.partidaId), ...partidaIdsDeCandidatos(candidatos), ...partidasExcipiente])]);

    if (!reservas.some((r) => r.partidaId === input.partidaId) && !partidasExcipiente.includes(input.partidaId)) {
      throw new DomainError("La partida elegida no está reservada para esta preparación.", { fields: ["partidaId"] });
    }

    const ajuste = await registrarAjusteEnTx(tx, session, {
      partidaId: input.partidaId,
      cantidad: input.cantidad,
      motivoAjuste: input.motivoAjuste,
      observacion: input.observacion ?? "Pérdida durante la preparación.",
      autorizadoPorId: input.autorizadoPorId,
      preparacionId: input.preparacionId,
    });

    let reservaAlcanza = true;
    const entradas = entradasDeReserva(reservas);
    try {
      const plan = await planificarConsumoEnTx(tx, session.tenantId, {
        preparacionId: input.preparacionId,
        fichaTecnicaId: preparacion.fichaTecnicaId,
        seleccion: { modo: "automatica", entradas, candidatos, autorizacionesPorLinea: autorizacionesDeReserva(reservas, entradas) },
        jornada,
      });
      // Re-plan excipiente and insumos before deleting reservas so a shortfall leaves existing reservas intact.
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
    } catch (e) {
      // On stock shortfall, the pérdida stands and existing reservas remain until recalculated.
      if (!(e instanceof DomainError || e instanceof NotFoundError)) throw e;
      reservaAlcanza = false;
    }

    return {
      output: { id: ajuste.id, reservaAlcanza } satisfies PerdidaRegistrada,
      audit: {
        entidadId: ajuste.id,
        valorNuevo: { ...ajuste.valorNuevo, reservaAlcanza },
        autorizadoPorId: input.autorizadoPorId,
      },
    };
  },
});

export async function registrarPerdidaReserva(input: RegistrarPerdidaReservaInput): Promise<PerdidaRegistrada> {
  const coFirma = await verificarCoFirmaPerdidaCommand.execute({ dtUsuarioId: input.dtUsuarioId, password: input.dtPassword });
  if (!coFirma.ok) throw new DomainError(coFirma.message);
  return registrarPerdidaInternalCommand.execute({
    preparacionId: input.preparacionId,
    partidaId: input.partidaId,
    cantidad: input.cantidad,
    motivoAjuste: input.motivoAjuste,
    observacion: input.observacion,
    autorizadoPorId: coFirma.dtUsuarioId,
  });
}
