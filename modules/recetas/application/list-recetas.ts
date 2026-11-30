import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { fechaIso, uuid } from "@/shared/validation";
import { inicioDeJornada, jornadaDe } from "@/shared/time/jornada";
import { ESTADOS_RECETA } from "../domain/receta";
import { FILTROS_PAGO_RECETA } from "../domain/pago";
import { PERIODOS_RESUMEN, inicioDePeriodo, type PeriodoResumen } from "../domain/periodo-resumen";
import { listRecetas as listRecetasRepo, countRecetasPorEstado, zonaHorariaTenant } from "../infrastructure/receta-repository";
import type { ListRecetasResult } from "../infrastructure/receta-repository";

export type { ListRecetasResult };

const listRecetasInput = z.object({
  estado: z.enum(ESTADOS_RECETA).optional(),
  pacienteId: uuid.optional(),
  medicoId: uuid.optional(),
  paciente: z.string().trim().max(100).optional(),
  medico: z.string().trim().max(100).optional(),
  numeroInterno: z.string().trim().optional(),
  desde: fechaIso.optional(),
  hasta: fechaIso.optional(),
  ingresoDesde: fechaIso.optional(),
  ingresoHasta: fechaIso.optional(),
  pago: z.enum(FILTROS_PAGO_RECETA).optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});

export type ListRecetasInput = z.infer<typeof listRecetasInput>;

export const listRecetasQuery = defineQuery({
  name: "recetas.listar",
  permiso: "recetas.crear",
  input: listRecetasInput,
  handler: async ({ tx, session, input }) => {
    return listRecetasRepo(tx, {
      tenantId: session.tenantId,
      estado: input.estado,
      pacienteId: input.pacienteId,
      medicoId: input.medicoId,
      paciente: input.paciente,
      medico: input.medico,
      numeroInterno: input.numeroInterno,
      desde: input.desde,
      hasta: input.hasta,
      ingresoDesde: input.ingresoDesde,
      ingresoHasta: input.ingresoHasta,
      pago: input.pago,
      page: input.page,
      pageSize: input.pageSize,
    });
  },
});

export async function listRecetas(input: ListRecetasInput): Promise<ListRecetasResult> {
  return listRecetasQuery.execute(input);
}

/** Gated on `recetas.crear` (not `reportes.ver`) for `/recetas` and the home dashboard. */
export interface ResumenRecetasPorEstado {
  estado: (typeof ESTADOS_RECETA)[number];
  cantidad: number;
}

export const resumenRecetasPorEstadoQuery = defineQuery({
  name: "recetas.resumenPorEstado",
  permiso: "recetas.crear",
  input: z.object({ periodo: z.enum(PERIODOS_RESUMEN).default("todos") }),
  handler: async ({ tx, session, input }): Promise<ResumenRecetasPorEstado[]> => {
    let ingresoDesde: Date | undefined;
    if (input.periodo !== "todos") {
      const zonaHoraria = await zonaHorariaTenant(tx, session.tenantId);
      const desde = inicioDePeriodo(input.periodo, jornadaDe(new Date(), zonaHoraria));
      ingresoDesde = desde ? inicioDeJornada(desde, zonaHoraria) : undefined;
    }
    const rows = await countRecetasPorEstado(tx, session.tenantId, ingresoDesde);
    const porEstado = new Map(rows.map((r) => [r.estado, r.cantidad]));
    return ESTADOS_RECETA.map((estado) => ({ estado, cantidad: porEstado.get(estado) ?? 0 }));
  },
});

export async function resumenRecetasPorEstado(periodo?: PeriodoResumen): Promise<ResumenRecetasPorEstado[]> {
  return resumenRecetasPorEstadoQuery.execute({ periodo });
}
