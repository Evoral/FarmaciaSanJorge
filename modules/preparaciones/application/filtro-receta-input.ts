import { z } from "zod";
import { FILTROS_PAGO_RECETA } from "@/modules/recetas/domain/pago";
import { fechaIso } from "@/shared/validation";

export const filtroRecetaInput = {
  paciente: z.string().trim().max(100).optional(),
  medico: z.string().trim().max(100).optional(),
  pago: z.enum(FILTROS_PAGO_RECETA).optional(),
  ingresoDesde: fechaIso.optional(),
  ingresoHasta: fechaIso.optional(),
  prescripcionDesde: fechaIso.optional(),
  prescripcionHasta: fechaIso.optional(),
};

type FiltroRecetaInput = z.output<z.ZodObject<typeof filtroRecetaInput>>;

export function filtroReceta(input: FiltroRecetaInput): FiltroRecetaInput {
  return {
    paciente: input.paciente,
    medico: input.medico,
    pago: input.pago,
    ingresoDesde: input.ingresoDesde,
    ingresoHasta: input.ingresoHasta,
    prescripcionDesde: input.prescripcionDesde,
    prescripcionHasta: input.prescripcionHasta,
  };
}
