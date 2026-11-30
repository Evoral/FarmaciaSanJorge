import { z } from "zod";
import { fechaIso, uuid } from "@/shared/validation";

/** `bigint` correlativo, accepted as a digit string (never `number`, to avoid precision loss for very large books). */
const numeroCorrelativo = z
  .string()
  .trim()
  .regex(/^\d+$/, "Debe ser un número entero positivo.")
  .transform((value) => BigInt(value));

const paginacion = {
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(200).default(20),
};

export const ESTADO_ASIENTO_FILTRO = ["VIGENTE", "ANULADO"] as const;

export const listAsientosRecetarioFiltro = z.object({
  fechaDesde: fechaIso.optional(),
  fechaHasta: fechaIso.optional(),
  numeroDesde: numeroCorrelativo.optional(),
  numeroHasta: numeroCorrelativo.optional(),
  estado: z.enum(ESTADO_ASIENTO_FILTRO).optional(),
  texto: z.string().trim().min(1).max(200).optional(),
  ...paginacion,
});

export type ListAsientosRecetarioFiltro = z.infer<typeof listAsientosRecetarioFiltro>;
export type ListAsientosRecetarioFiltroInput = z.input<typeof listAsientosRecetarioFiltro>;

export const exportarLibroFiltro = listAsientosRecetarioFiltro.omit({ page: true, pageSize: true });

export type ExportarLibroFiltro = z.infer<typeof exportarLibroFiltro>;
export type ExportarLibroFiltroInput = z.input<typeof exportarLibroFiltro>;

export const TIPO_LIBRO_CONTRALOR = ["PSICOTROPICO", "ESTUPEFACIENTE"] as const;

export const listContralorFiltro = z.object({
  tipoLibro: z.enum(TIPO_LIBRO_CONTRALOR).optional(),
  drogaId: uuid.optional(),
  fechaDesde: fechaIso.optional(),
  fechaHasta: fechaIso.optional(),
  ...paginacion,
});

export type ListContralorFiltro = z.infer<typeof listContralorFiltro>;
