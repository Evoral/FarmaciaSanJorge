import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import {
  listJornadasPendientes as listJornadasPendientesDb,
  getResumenPendientes,
} from "../infrastructure/jornadas-queries";
import { jornadaActualTenant, getPlazoFirmaDias } from "../infrastructure/referencias-repository";
import { filtrarJornadasQueRequierenFirma } from "../domain/pendientes";
import { calcularAntiguedadDias, calcularFueraDeTermino } from "../domain/demora";

export interface JornadaPendienteItem {
  fecha: string;
  cantidadRecetario: number;
  cantidadContralor: number;
  antiguedadDias: number;
  fueraDeTermino: boolean;
  /** `true` only for the oldest pending row, which is the only one signable next (INV-C19). */
  esLaMasAntigua: boolean;
}

export const listJornadasPendientesQuery = defineQuery({
  name: "cierres.jornadas.pendientes",
  permiso: "cierres.ver",
  input: z.object({}),
  handler: async ({ tx, session }): Promise<JornadaPendienteItem[]> => {
    const rows = await listJornadasPendientesDb(tx, session.tenantId);
    const jornadaActual = await jornadaActualTenant(tx, session.tenantId);
    const plazoFirmaDias = await getPlazoFirmaDias(tx, session.tenantId);

    const pendientes = filtrarJornadasQueRequierenFirma(rows);

    return pendientes.map((row, index) => ({
      fecha: row.fecha,
      cantidadRecetario: row.cantidadRecetario,
      cantidadContralor: row.cantidadContralor,
      antiguedadDias: calcularAntiguedadDias(row.fecha, jornadaActual),
      fueraDeTermino: calcularFueraDeTermino({ jornadaActual, fecha: row.fecha, plazoFirmaDias }),
      esLaMasAntigua: index === 0,
    }));
  },
});

export async function listJornadasPendientes(): Promise<JornadaPendienteItem[]> {
  return listJornadasPendientesQuery.execute({});
}

export interface ResumenPendientes {
  cantidad: number;
  masAntigua: { fecha: string; antiguedadDias: number; fueraDeTermino: boolean } | null;
}

export const resumenJornadasPendientesQuery = defineQuery({
  name: "cierres.jornadas.resumenPendientes",
  permiso: "cierres.ver",
  input: z.object({}),
  handler: async ({ tx, session }): Promise<ResumenPendientes> => {
    const resumen = await getResumenPendientes(tx, session.tenantId);
    if (resumen.cantidad === 0 || !resumen.masAntiguaFecha) {
      return { cantidad: resumen.cantidad, masAntigua: null };
    }

    const jornadaActual = await jornadaActualTenant(tx, session.tenantId);
    const plazoFirmaDias = await getPlazoFirmaDias(tx, session.tenantId);

    return {
      cantidad: resumen.cantidad,
      masAntigua: {
        fecha: resumen.masAntiguaFecha,
        antiguedadDias: calcularAntiguedadDias(resumen.masAntiguaFecha, jornadaActual),
        fueraDeTermino: calcularFueraDeTermino({ jornadaActual, fecha: resumen.masAntiguaFecha, plazoFirmaDias }),
      },
    };
  },
});

export async function resumenJornadasPendientes(): Promise<ResumenPendientes> {
  return resumenJornadasPendientesQuery.execute({});
}
