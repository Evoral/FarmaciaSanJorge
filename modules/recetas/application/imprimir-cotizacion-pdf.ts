/**
 * Generates a quote ticket PDF without saving (openspec/specs/presupuesto-receta/spec.md).
 * Price is recomputed server-side from the draft, never trusted from the browser; paciente/médico are print-only.
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { formatFecha } from "@/shared/format/fecha";
import { FORMA_FARMACEUTICA_LABELS } from "@/shared/labels/enum-labels";
import { getMarcaTenant } from "@/modules/farmacia/application/get-marca-tenant";
import { armarTicketCotizacion, type TicketCotizacion } from "../domain/ticket-cotizacion";
import { buildTicketCotizacionPdf } from "../infrastructure/ticket-cotizacion-pdf";
import { zonaHorariaTenant } from "../infrastructure/receta-repository";
import { itemInput } from "./crear-receta";
import { presupuestar } from "./presupuestar-receta";

const nombreImpreso = z
  .string()
  .trim()
  .max(200)
  .transform((valor) => valor || null)
  .nullable()
  .default(null);

const imprimirCotizacionInput = z.object({
  items: z.array(itemInput).min(1, "La receta debe tener al menos un ítem."),
  paciente: nombreImpreso,
  medico: nombreImpreso,
  farmacia: z.string(),
});

export type ImprimirCotizacionWireInput = Omit<z.input<typeof imprimirCotizacionInput>, "farmacia">;

export const getTicketCotizacionQuery = defineQuery({
  name: "recetas.cotizacion.ticket",
  permiso: "cotizaciones.calcular",
  input: imprimirCotizacionInput,
  handler: async ({ tx, session, input }): Promise<TicketCotizacion> => {
    const presupuesto = await presupuestar(tx, session.tenantId, input.items);
    const zonaHoraria = await zonaHorariaTenant(tx, session.tenantId);
    return armarTicketCotizacion({
      farmacia: input.farmacia,
      fecha: formatFecha(new Date(), zonaHoraria),
      paciente: input.paciente,
      medico: input.medico,
      items: input.items.map((item) => item.descripcion?.trim() || FORMA_FARMACEUTICA_LABELS[item.formaFarmaceutica]),
      presupuesto,
    });
  },
});

export async function imprimirCotizacionPdf(input: ImprimirCotizacionWireInput): Promise<Buffer> {
  const marca = await getMarcaTenant();
  const ticket = await getTicketCotizacionQuery.execute({ ...input, farmacia: marca?.nombre ?? "" });
  return buildTicketCotizacionPdf(ticket);
}
