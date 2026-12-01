/**
 * Read-only query for "Recalcular reserva" (openspec/specs/reserva-stock-preparacion/spec.md R1b); prefills with current reservas.
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { can } from "@/shared/auth/authorize";
import { DomainError, NotFoundError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { dec } from "@/shared/decimal";
import { getPreparacionParaAccion } from "../infrastructure/preparacion-repository";
import { listReservasDePreparacion } from "../infrastructure/reserva-repository";
import { construirDatosConfirmacion, type DatosConfirmacion, type EntradaReservada } from "./datos-confirmacion";

const getRecalculoDeReservaInput = z.object({ preparacionId: uuid });

export const getRecalculoDeReservaQuery = defineQuery({
  name: "preparaciones.recalculoDeReserva",
  permiso: "preparaciones.iniciar",
  input: getRecalculoDeReservaInput,
  handler: async ({ tx, session, input }): Promise<DatosConfirmacion> => {
    const preparacion = await getPreparacionParaAccion(tx, session.tenantId, input.preparacionId);
    if (!preparacion) throw new NotFoundError("Preparación no encontrada.");
    const reservas = preparacion.estado === "INICIADA" ? await listReservasDePreparacion(tx, session.tenantId, preparacion.id) : [];
    if (reservas.length === 0) throw new DomainError("Esta preparación no tiene stock reservado.");

    const porLinea = new Map<string, EntradaReservada>();
    for (const r of reservas) {
      const entrada = porLinea.get(r.lineaPesajeId) ?? {
        cantidadManual: r.cantidadManual,
        equivalenciaManual: r.equivalenciaManual,
        motivoAperturaAdicional: r.motivoAperturaAdicional,
        partidaIds: [],
        cantidadReal: r.cantidadReal,
      };
      if (dec(r.cantidad).greaterThan(0)) entrada.partidaIds.push(r.partidaId);
      porLinea.set(r.lineaPesajeId, entrada);
    }

    const datos = await construirDatosConfirmacion(tx, session.tenantId, preparacion.fichaTecnicaId, preparacion.id);
    return { ...datos, puedeElaborarLote: can(session, "stock.lote.elaborar"), lineas: datos.lineas.map((linea) => ({ ...linea, reserva: porLinea.get(linea.id) ?? null })) };
  },
});

export async function getRecalculoDeReserva(preparacionId: string): Promise<DatosConfirmacion> {
  return getRecalculoDeReservaQuery.execute({ preparacionId });
}
