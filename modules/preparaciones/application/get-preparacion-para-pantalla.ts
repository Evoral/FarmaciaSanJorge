/**
 * Read-only query for `/preparaciones/[id]` (shares `construirDatosConfirmacion` with the toma workspace).
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { can } from "@/shared/auth/authorize";
import { NotFoundError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { hrefVolverDePreparacion } from "../domain/toma";
import { getPreparacionParaAccion, getRecetaDePreparacion } from "../infrastructure/preparacion-repository";
import { listDrogasEquivalenciaManualDePreparacion, listReservasDePreparacion } from "../infrastructure/reserva-repository";
import { construirDatosConfirmacion, type DatosConfirmacion } from "./datos-confirmacion";

export type { LineaPantalla } from "./datos-confirmacion";

const getPreparacionParaPantallaInput = z.object({ preparacionId: uuid });

export interface PreparacionParaPantalla extends DatosConfirmacion {
  id: string;
  estado: string;
  hrefVolver: string;
  conReserva: boolean;
  /** Droga names weighed with `equivalencia_manual = true`, highlighted for review on the detail screen. */
  equivalenciaManualDrogas: string[];
}

export const getPreparacionParaPantallaQuery = defineQuery({
  name: "preparaciones.pantalla",
  permiso: "preparaciones.iniciar",
  input: getPreparacionParaPantallaInput,
  handler: async ({ tx, session, input }): Promise<PreparacionParaPantalla> => {
    const preparacion = await getPreparacionParaAccion(tx, session.tenantId, input.preparacionId);
    if (!preparacion) throw new NotFoundError("Preparación no encontrada.");

    const datos = await construirDatosConfirmacion(tx, session.tenantId, preparacion.fichaTecnicaId, preparacion.id);
    const receta = await getRecetaDePreparacion(tx, session.tenantId, preparacion.itemRecetaId);
    const conReserva = preparacion.estado === "INICIADA" && (await listReservasDePreparacion(tx, session.tenantId, preparacion.id)).length > 0;
    const equivalenciaManualDrogas = await listDrogasEquivalenciaManualDePreparacion(
      tx,
      session.tenantId,
      preparacion.id,
      preparacion.estado,
    );
    return {
      ...datos,
      puedeElaborarLote: can(session, "stock.lote.elaborar"),
      id: preparacion.id,
      estado: preparacion.estado,
      hrefVolver: hrefVolverDePreparacion(preparacion.estado, receta),
      conReserva,
      equivalenciaManualDrogas,
    };
  },
});

export async function getPreparacionParaPantalla(preparacionId: string): Promise<PreparacionParaPantalla> {
  return getPreparacionParaPantallaQuery.execute({ preparacionId });
}
