import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import {
  alertasBajoMinimo,
  alertasPorVencer,
  alertasVencidasConSaldo,
  contarDrogasBajoMinimo,
} from "../infrastructure/alertas-queries";
import type { AlertaBajoMinimo, AlertaPorVencer, AlertaVencidaConSaldo } from "../infrastructure/alertas-queries";
import { getDiasAlertaVencimiento } from "../infrastructure/referencias-repository";

const alertasStockInput = z.object({});

export interface AlertasStockResult {
  bajoMinimo: AlertaBajoMinimo[];
  porVencer: AlertaPorVencer[];
  vencidasConSaldo: AlertaVencidaConSaldo[];
  diasAlertaVencimiento: number;
}

export const alertasStockQuery = defineQuery({
  name: "stock.alertas.listar",
  permiso: "stock.ver",
  input: alertasStockInput,
  handler: async ({ tx, session }): Promise<AlertasStockResult> => {
    const diasAlertaVencimiento = await getDiasAlertaVencimiento(tx, session.tenantId);
    const bajoMinimo = await alertasBajoMinimo(tx, session.tenantId);
    const porVencer = await alertasPorVencer(tx, session.tenantId, diasAlertaVencimiento);
    const vencidasConSaldo = await alertasVencidasConSaldo(tx, session.tenantId);
    return { bajoMinimo, porVencer, vencidasConSaldo, diasAlertaVencimiento };
  },
});

export async function alertasStock(): Promise<AlertasStockResult> {
  return alertasStockQuery.execute({});
}

export const resumenBajoMinimoQuery = defineQuery({
  name: "stock.alertas.bajo-minimo.resumen",
  permiso: "stock.ver",
  input: alertasStockInput,
  handler: async ({ tx, session }): Promise<number> => contarDrogasBajoMinimo(tx, session.tenantId),
});

export async function resumenBajoMinimo(): Promise<number> {
  return resumenBajoMinimoQuery.execute({});
}
