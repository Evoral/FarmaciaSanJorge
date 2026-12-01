/**
 * Initiates a preparación and reserves its stock in one transaction (openspec/specs/reserva-stock-preparacion/spec.md R1/R2/R23);
 * no `movimiento_stock` or libro asiento is written yet.
 * Lock order: `ficha (advisory) -> receta -> item_receta -> partidas`.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { authorize } from "@/shared/auth/authorize";
import { decimalString, uuid } from "@/shared/validation";
import { iniciarPreparacionEnTx } from "./iniciar-preparacion";
import {
  comoErrorDeDominio,
  lineaEntradaInput,
  pesadaAutorizadaPorIdInput,
  type CoFirmaPesadaInput,
  type LineaEntradaInput,
} from "./confirmar-preparacion";
import { planificarConsumoEnTx, type LineaPlanificada } from "./planificar-consumo";
import { autorizacionDePesadaReal } from "./co-firma-pesada-real";
import { partidasCandidatasExcipienteEnTx, reservarExcipienteEnTx } from "./excipiente-preparacion";
import { partidasCandidatasInsumosEnTx, reservarInsumosEnTx } from "./insumos-preparacion";
import { INSUMOS_MAX } from "./guardar-insumos-borrador";
import { TIPOS_INSUMO, type TipoInsumo } from "../domain/insumo";
import { jornadaActualTenant } from "../infrastructure/preparacion-repository";
import { insertReservas, type ReservaDePreparacion } from "../infrastructure/reserva-repository";

const reservarStockPreparacionInput = z.object({
  fichaTecnicaId: uuid,
  lineas: z.array(lineaEntradaInput).default([]),
  pesadaAutorizadaPorId: pesadaAutorizadaPorIdInput,
  excipiente: z.object({ drogaId: uuid, cantidad: decimalString, porUnidad: z.boolean().default(false) }).optional(),
  insumos: z.array(z.object({ tipo: z.enum(TIPOS_INSUMO), drogaId: uuid, cantidad: decimalString })).max(INSUMOS_MAX).default([]),
});

export interface ReservarStockPreparacionInput extends CoFirmaPesadaInput {
  fichaTecnicaId: string;
  lineas?: LineaEntradaInput[];
  excipiente?: { drogaId: string; cantidad: string; porUnidad?: boolean };
  insumos?: { tipo: TipoInsumo; drogaId: string; cantidad: string }[];
}

export const reservarStockPreparacionCommand = defineCommand({
  name: "preparaciones.reservarStock",
  permiso: "preparaciones.confirmar",
  input: reservarStockPreparacionInput,
  audit: { entidad: "preparacion", accion: TipoAccion.CREAR },
  handler: async ({ tx, session, input }) => {
    // The pipeline checks one permiso: starting a preparación needs its own.
    authorize(session, "preparaciones.iniciar");

    try {
      const iniciada = await iniciarPreparacionEnTx(tx, session, input.fichaTecnicaId);
      const jornada = await jornadaActualTenant(tx, session.tenantId);
      const partidasExcipiente = input.excipiente
        ? await partidasCandidatasExcipienteEnTx(tx, session.tenantId, { preparacionId: iniciada.id, drogaId: input.excipiente.drogaId })
        : [];
      const partidasInsumos = await partidasCandidatasInsumosEnTx(tx, session.tenantId, { preparacionId: iniciada.id, drogaIds: input.insumos.map((i) => i.drogaId) });
      const plan = await planificarConsumoEnTx(tx, session.tenantId, {
        partidasAdicionales: [...partidasExcipiente, ...partidasInsumos],
        preparacionId: iniciada.id,
        fichaTecnicaId: input.fichaTecnicaId,
        seleccion: { modo: "automatica", entradas: input.lineas, pesadaAutorizadaPorId: input.pesadaAutorizadaPorId },
        jornada,
      });

      await insertReservas(tx, { tenantId: session.tenantId, preparacionId: iniciada.id, reservadaPorId: session.usuario.id, reservas: reservasDelPlan(plan) });
      const excipiente = await reservarExcipienteEnTx(tx, session, {
        preparacionId: iniciada.id,
        fichaTecnicaId: input.fichaTecnicaId,
        excipiente: input.excipiente ?? null,
        jornada,
      });
      const insumos = await reservarInsumosEnTx(tx, session, { preparacionId: iniciada.id, insumos: input.insumos, jornada });

      return {
        output: { id: iniciada.id },
        audit: {
          entidadId: iniciada.id,
          valorNuevo: {
            fichaTecnicaId: input.fichaTecnicaId,
            fichaTecnica: iniciada.fichaTecnica,
            ...(iniciada.tomadaPor ? { tomadaPor: iniciada.tomadaPor } : {}),
            estado: "INICIADA",
            reservaStock: resumenDelPlan(plan),
            ...pesadasDelPlan(plan),
            ...(excipiente ? { excipiente } : {}),
            ...(insumos.length > 0 ? { insumos } : {}),
          },
        },
      };
    } catch (e) {
      throw comoErrorDeDominio(e);
    }
  },
});

export function reservasDelPlan(plan: readonly LineaPlanificada[]): ReservaDePreparacion[] {
  return plan.flatMap(({ linea, elegido, split }) => {
    const esEquivalenciaManual = Boolean(!linea.esEnraseManual && elegido.equivalenciaManual);
    const esManual = linea.esEnraseManual || esEquivalenciaManual;
    return elegido.partidaIds.map((partidaId) => ({
      lineaPesajeId: linea.id,
      partidaId,
      cantidad: (split.find((parte) => parte.partidaId === partidaId)?.cantidad ?? 0).toString(),
      cantidadManual: esManual && elegido.cantidadManual ? elegido.cantidadManual.toString() : null,
      ...(esEquivalenciaManual ? { equivalenciaManual: true } : {}),
      motivoAperturaAdicional: elegido.motivoAperturaAdicional ?? null,
      cantidadReal: !esManual && elegido.cantidadReal ? elegido.cantidadReal.toString() : null,
      pesadaAutorizadaPorId: elegido.pesadaAutorizadaPorId ?? null,
    }));
  });
}

export function pesadasDelPlan(plan: readonly LineaPlanificada[]): { pesadasReales?: { droga: string; esperada: string; real: string; autorizadoPorId: string | null }[] } {
  const pesadas = plan.flatMap(({ linea, pesada }) => {
    if (!pesada) return [];
    const simbolo = linea.unidad.tipoMagnitud === "ACTIVIDAD" ? linea.unidadStock.simbolo : linea.unidadSimbolo;
    return [{ droga: linea.drogaNombre, esperada: `${pesada.esperada.toString()} ${simbolo}`, real: `${pesada.real.toString()} ${simbolo}`, autorizadoPorId: pesada.autorizadoPorId }];
  });
  return pesadas.length > 0 ? { pesadasReales: pesadas } : {};
}

export function resumenDelPlan(plan: readonly LineaPlanificada[]): { droga: string; lote: string; cantidad: string }[] {
  return plan.flatMap(({ linea, split, partidas }) =>
    split.map((parte) => ({
      droga: linea.drogaNombre,
      lote: partidas.find((p) => p.id === parte.partidaId)?.lote ?? parte.partidaId,
      cantidad: `${parte.cantidad.toString()} ${linea.unidadStock.simbolo}`,
    })),
  );
}

export async function reservarStockPreparacion(input: ReservarStockPreparacionInput): Promise<{ id: string }> {
  const { dtUsuarioId, dtPassword, ...resto } = input;
  const pesadaAutorizadaPorId = await autorizacionDePesadaReal({ dtUsuarioId, dtPassword });
  return reservarStockPreparacionCommand.execute({ ...resto, pesadaAutorizadaPorId });
}
