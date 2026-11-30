import { z } from "zod";
import { fechaIso } from "@/shared/validation";

export { fechaIso };

const paginacion = {
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(200).default(20),
};

export const listCierresFiltro = z.object({
  fechaDesde: fechaIso.optional(),
  fechaHasta: fechaIso.optional(),
  ...paginacion,
});

export type ListCierresFiltro = z.infer<typeof listCierresFiltro>;

export const listAsientosJornadaFiltro = z.object({
  fecha: fechaIso,
  ...paginacion,
});

export type ListAsientosJornadaFiltroInput = z.input<typeof listAsientosJornadaFiltro>;
export type ListCierresFiltroInput = z.input<typeof listCierresFiltro>;

export const reporteCumplimientoFiltro = z.object({
  fechaDesde: fechaIso.optional(),
  fechaHasta: fechaIso.optional(),
});

export type ReporteCumplimientoFiltro = z.infer<typeof reporteCumplimientoFiltro>;
export type ReporteCumplimientoFiltroInput = z.input<typeof reporteCumplimientoFiltro>;

export const reporteCumplimientoPaginadoFiltro = reporteCumplimientoFiltro.extend(paginacion);

export type ReporteCumplimientoPaginadoFiltroInput = z.input<typeof reporteCumplimientoPaginadoFiltro>;
