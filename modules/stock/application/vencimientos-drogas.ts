/** openspec/specs/reanalisis-partida/spec.md (insumos excluded). */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import {
  alertasPorVencer,
  alertasVencidasConSaldo,
  getDiasAlertaVencimiento,
  jornadaActualTenant,
  resumenVencimientosDrogas as resumenVencimientosDrogasRepo,
} from "../infrastructure/partida-repository";
import type { AlertaPorVencer, ResumenVencimientosDrogas } from "../infrastructure/partida-repository";
import { esDtVigenteHoy } from "../infrastructure/co-firma-repository";

export type VencimientoDroga = AlertaPorVencer;
export type { ResumenVencimientosDrogas };

export interface VencimientosDrogasResult {
  vencidas: VencimientoDroga[];
  porVencer: VencimientoDroga[];
  diasAlertaVencimiento: number;
  jornadaActual: string;
  sesionEsDtVigente: boolean;
}

const sinInput = z.object({});

export const listVencimientosDrogasQuery = defineQuery({
  name: "stock.vencimientos.listar",
  permiso: "stock.ver",
  input: sinInput,
  handler: async ({ tx, session }): Promise<VencimientosDrogasResult> => {
    const diasAlertaVencimiento = await getDiasAlertaVencimiento(tx, session.tenantId);
    const vencidas = await alertasVencidasConSaldo(tx, session.tenantId);
    const porVencer = await alertasPorVencer(tx, session.tenantId, diasAlertaVencimiento);
    return {
      vencidas: vencidas.filter((a) => a.esDroga),
      porVencer: porVencer.filter((a) => a.esDroga),
      diasAlertaVencimiento,
      jornadaActual: await jornadaActualTenant(tx, session.tenantId),
      sesionEsDtVigente: await esDtVigenteHoy(tx, session.tenantId, session.usuario.id),
    };
  },
});

export async function listVencimientosDrogas(): Promise<VencimientosDrogasResult> {
  return listVencimientosDrogasQuery.execute({});
}

export const resumenVencimientosDrogasQuery = defineQuery({
  name: "stock.vencimientos.resumen",
  permiso: "stock.ver",
  input: sinInput,
  handler: async ({ tx, session }): Promise<ResumenVencimientosDrogas> => {
    const diasAlertaVencimiento = await getDiasAlertaVencimiento(tx, session.tenantId);
    return resumenVencimientosDrogasRepo(tx, session.tenantId, diasAlertaVencimiento);
  },
});

export async function resumenVencimientosDrogas(): Promise<ResumenVencimientosDrogas> {
  return resumenVencimientosDrogasQuery.execute({});
}
