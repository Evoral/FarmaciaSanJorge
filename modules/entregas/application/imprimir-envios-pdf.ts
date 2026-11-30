/**
 * `imprimirEnviosPdf` (openspec/specs/envios-repartidores/spec.md E8-E11): builds the repartidor's "Hoja de envíos" PDF.
 * `conImporte` is decided server-side from `cotizaciones.ver`, and the input carries no patient identifiers.
 * Intentionally uses `defineQuery` without audit: a PIN-configurable `defineCommand` would fail on a GET route without an operador.
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { can } from "@/shared/auth/authorize";
import { NotFoundError } from "@/shared/errors";
import { jornadaDe } from "@/shared/time/jornada";
import { fechaIso, uuid } from "@/shared/validation";
import { nombreArchivoHojaEnvios } from "../domain/hoja-envios";
import {
  getFarmaciaParaHoja,
  getRepartidorDeEntrega,
  listEnviosDeRepartidor,
  zonaHorariaTenant,
} from "../infrastructure/entrega-repository";
import type { EnvioDeRepartidor, FarmaciaParaHoja, RepartidorDeEntrega } from "../infrastructure/entrega-repository";
import { getLogoTenant } from "@/modules/farmacia/application/get-marca-tenant";
import { logoParaPdf } from "@/shared/pdf/logo";
import { buildEnviosPdf } from "../infrastructure/envios-pdf";

export const imprimirEnviosPdfInput = z.object({
  repartidorId: uuid,
  fecha: fechaIso.optional(),
});

export type ImprimirEnviosPdfInput = z.input<typeof imprimirEnviosPdfInput>;

export interface HojaEnviosDatos {
  farmacia: FarmaciaParaHoja;
  repartidor: RepartidorDeEntrega;
  envios: EnvioDeRepartidor[];
  conImporte: boolean;
  zonaHoraria: string;
  generadaPor: string;
}

export const getHojaEnviosQuery = defineQuery({
  name: "entregas.envios.hoja",
  permiso: "entregas.registrar",
  input: imprimirEnviosPdfInput,
  handler: async ({ tx, session, input }): Promise<HojaEnviosDatos> => {
    const repartidor = await getRepartidorDeEntrega(tx, session.tenantId, input.repartidorId);
    if (!repartidor) throw new NotFoundError("El repartidor no existe.");
    const conImporte = can(session, "cotizaciones.ver");
    return {
      farmacia: await getFarmaciaParaHoja(tx, session.tenantId),
      repartidor,
      envios: await listEnviosDeRepartidor(tx, { tenantId: session.tenantId, repartidorId: repartidor.id, fecha: input.fecha ?? null, conPrecio: conImporte }),
      conImporte,
      zonaHoraria: await zonaHorariaTenant(tx, session.tenantId),
      generadaPor: `${session.usuario.apellido}, ${session.usuario.nombre}`,
    };
  },
});

export interface EnviosPdfResult {
  pdf: Buffer;
  /** Never includes patient data. */
  filename: string;
}

export async function imprimirEnviosPdf(input: ImprimirEnviosPdfInput): Promise<EnviosPdfResult> {
  const datos = await getHojaEnviosQuery.execute(input);
  const fecha = input.fecha ?? null;
  const logo = logoParaPdf(await getLogoTenant());
  const pdf = await buildEnviosPdf({ ...datos, logo, fecha, generadaEn: new Date() });
  return { pdf, filename: nombreArchivoHojaEnvios(datos.repartidor.apellido, fecha) };
}

/** Today in the farmacia's time zone (not UTC or browser time). */
export const getFechaHoyEnviosQuery = defineQuery({
  name: "entregas.envios.fechaHoy",
  permiso: "entregas.registrar",
  input: z.object({}),
  handler: async ({ tx, session }): Promise<string> => jornadaDe(new Date(), await zonaHorariaTenant(tx, session.tenantId)),
});

export async function getFechaHoyEnvios(): Promise<string> {
  return getFechaHoyEnviosQuery.execute({});
}
