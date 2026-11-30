/**
 * Direct anulación is refused while any item has an INICIADA preparación (confirming it later would
 * create a Libro asiento for an ANULADA receta) or an active SISTEMA asiento (must be annulled from
 * the Libro, which auto-annuls the receta; openspec/specs/libro-recetario-y-contralor/spec.md §1).
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { DomainError, NotFoundError, ValidationError } from "@/shared/errors";
import { nonEmptyString, uuid } from "@/shared/validation";
import { listAsientosEnEfectoDeReceta } from "@/modules/libro/application/asientos-en-efecto";
import { MENSAJE_ANULACION_BLOQUEADA_POR_LIBRO, decidirAnulacion, mensajePreparacionEnCurso } from "../domain/anulacion";
import { puedeAnular } from "../domain/receta";
import {
  anularReceta as anularRecetaRepo,
  getRecetaParaAccion,
  itemsConPreparacionIniciada,
  listItemIds,
  lockRecetaParaAccion,
} from "../infrastructure/receta-repository";

const anularRecetaInput = z.object({ id: uuid, motivo: nonEmptyString });

export type AnularRecetaInput = z.infer<typeof anularRecetaInput>;

export const anularRecetaCommand = defineCommand({
  name: "recetas.anular",
  permiso: "recetas.anular",
  input: anularRecetaInput,
  audit: { entidad: "receta", accion: TipoAccion.ANULAR },
  handler: async ({ tx, session, input }) => {
    const locked = await lockRecetaParaAccion(tx, session.tenantId, input.id);
    if (!locked) throw new NotFoundError("Receta no encontrada.");

    const actual = await getRecetaParaAccion(tx, session.tenantId, input.id);
    if (!actual) throw new NotFoundError("Receta no encontrada.");

    if (!puedeAnular(actual.estado)) {
      throw new DomainError(`La receta no se puede anular: su estado (${actual.estado}) ya es terminal.`);
    }

    const decision = decidirAnulacion({
      estado: actual.estado,
      itemIds: await listItemIds(tx, session.tenantId, input.id),
      asientosEnEfecto: await listAsientosEnEfectoDeReceta(tx, session.tenantId, input.id),
      itemsConPreparacionIniciada: await itemsConPreparacionIniciada(tx, session.tenantId, input.id),
    });
    if (decision.tipo === "bloqueada-libro") throw new ValidationError(MENSAJE_ANULACION_BLOQUEADA_POR_LIBRO);
    if (decision.tipo === "bloqueada-preparacion") throw new ValidationError(mensajePreparacionEnCurso(decision.item));

    await anularRecetaRepo(tx, session.tenantId, input.id, input.motivo);

    return {
      output: { id: input.id },
      audit: {
        entidadId: input.id,
        motivo: input.motivo,
        valorAnterior: { estado: actual.estado },
        valorNuevo: { estado: "ANULADA" },
      },
    };
  },
});

export async function anularReceta(input: AnularRecetaInput): Promise<{ id: string }> {
  return anularRecetaCommand.execute(input);
}
