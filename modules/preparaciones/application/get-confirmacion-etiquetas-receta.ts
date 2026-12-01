/**
 * What the toma's first print needs to confirm a receta from the Confirmadas list
 * (openspec/specs/reserva-stock-preparacion/spec.md R26, openspec/specs/hoja-etiquetas/spec.md R14).
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { uuid } from "@/shared/validation";
import { NotFoundError } from "@/shared/errors";
import { FORMA_FARMACEUTICA_LABELS, etiquetaDe } from "@/shared/labels/enum-labels";
import { estadoItemToma, itemsSinReserva, mensajeItemsSinReserva } from "../domain/toma";
import { getMesesVencimientoPreparado } from "../infrastructure/preparacion-repository";
import { getRecetaDeToma } from "../infrastructure/toma-queries";

export interface ItemAConfirmar {
  preparacionId: string;
  numero: number;
  nombre: string;
  formaFarmaceutica: string;
}

export interface ConfirmacionEtiquetasDeReceta {
  recetaId: string;
  items: ItemAConfirmar[];
  mesesVencimiento: number;
  /** Why the receta can not be confirmed from the list; the toma workspace resolves it. */
  bloqueo: string | null;
}

const getConfirmacionEtiquetasRecetaInput = z.object({ recetaId: uuid });

export const getConfirmacionEtiquetasRecetaQuery = defineQuery({
  name: "preparaciones.etiquetas.confirmacion.ver",
  permiso: "preparaciones.confirmar",
  input: getConfirmacionEtiquetasRecetaInput,
  handler: async ({ tx, session, input }): Promise<ConfirmacionEtiquetasDeReceta> => {
    const receta = await getRecetaDeToma(tx, session.tenantId, input.recetaId);
    if (!receta) throw new NotFoundError("La receta no existe.");

    const estados = receta.items.map((item) => estadoItemToma(item.preparacion));
    const sinReserva = itemsSinReserva(estados);
    const sinAlcance = receta.items.flatMap((item, i) => (estados[i] === "RESERVADA" && item.preparacion && !item.preparacion.reservaAlcanza ? [i + 1] : []));
    const items = receta.items.flatMap((item, i) =>
      estados[i] === "RESERVADA" && item.preparacion
        ? [
            {
              preparacionId: item.preparacion.id,
              numero: i + 1,
              nombre: item.descripcion ?? etiquetaDe(FORMA_FARMACEUTICA_LABELS, item.formaFarmaceutica),
              formaFarmaceutica: item.formaFarmaceutica,
            },
          ]
        : [],
    );

    const bloqueo =
      sinReserva.length > 0
        ? mensajeItemsSinReserva(sinReserva)
        : sinAlcance.length > 0
          ? `Recalculá la reserva ${sinAlcance.length === 1 ? `del ítem ${sinAlcance[0]}` : `de los ítems ${sinAlcance.join(", ")}`} para imprimir las etiquetas.`
          : items.length === 0
            ? "Esta receta no tiene ítems para confirmar."
            : null;

    return { recetaId: receta.id, items, mesesVencimiento: await getMesesVencimientoPreparado(tx, session.tenantId), bloqueo };
  },
});

export async function getConfirmacionEtiquetasReceta(recetaId: string): Promise<ConfirmacionEtiquetasDeReceta> {
  return getConfirmacionEtiquetasRecetaQuery.execute({ recetaId });
}
