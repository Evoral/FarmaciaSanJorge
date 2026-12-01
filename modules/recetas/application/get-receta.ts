import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { uuid } from "@/shared/validation";
import { listAsientosEnEfectoDeReceta } from "@/modules/libro/application/asientos-en-efecto";
import type { AsientoEnEfecto } from "@/modules/libro/application/asientos-en-efecto";
import { getRecetaConItems } from "../infrastructure/detalle-queries";
import type { RecetaDetalle } from "../infrastructure/detalle-queries";
import { itemsConPreparacionIniciada } from "../infrastructure/receta-repository";

export interface RecetaDetalleVista extends RecetaDetalle {
  asientosEnEfecto: AsientoEnEfecto[];
  itemsConPreparacionIniciada: string[];
}

export type { RecetaDetalle };

const getRecetaInput = z.object({ id: uuid });

export const getRecetaQuery = defineQuery({
  name: "recetas.ver",
  permiso: "recetas.crear",
  input: getRecetaInput,
  handler: async ({ tx, session, input }): Promise<RecetaDetalleVista | null> => {
    const receta = await getRecetaConItems(tx, session.tenantId, input.id);
    if (!receta) return null;
    return {
      ...receta,
      asientosEnEfecto: await listAsientosEnEfectoDeReceta(tx, session.tenantId, receta.id),
      itemsConPreparacionIniciada: await itemsConPreparacionIniciada(tx, session.tenantId, receta.id),
    };
  },
});

export async function getReceta(id: string): Promise<RecetaDetalleVista | null> {
  return getRecetaQuery.execute({ id });
}
