/**
 * Deactivates a size (never deleted; `fsj_app` has no DELETE); `motivo` goes to the audit trail.
 * Locks all active sizes first so concurrent bajas cannot leave zero active sizes for printing.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { nonEmptyString, uuid } from "@/shared/validation";
import { dejaSinTamanoActivo } from "../domain/etiqueta-tamano";
import { cambiarActivoEtiquetaTamano, getEtiquetaTamano, lockEtiquetaTamano, lockEtiquetaTamanosActivos } from "../infrastructure/etiqueta-tamano-repository";
import { NO_ENCONTRADO_MESSAGE } from "./editar-etiqueta-tamano";

const darDeBajaEtiquetaTamanoInput = z.object({ id: uuid, motivo: nonEmptyString }).strict();

export const ULTIMO_ACTIVO_MESSAGE = "Debe quedar al menos un tamaño de etiqueta activo.";

export type DarDeBajaEtiquetaTamanoInput = z.infer<typeof darDeBajaEtiquetaTamanoInput>;

export const darDeBajaEtiquetaTamanoCommand = defineCommand({
  name: "etiquetaTamanos.baja",
  permiso: "config.editar",
  input: darDeBajaEtiquetaTamanoInput,
  audit: { entidad: "etiqueta_tamano", accion: "BAJA" },
  handler: async ({ tx, session, input }) => {
    // Active rows first (fixed id order), then the target: a baja holding the target while waiting on the active set could deadlock with another baja.
    const activos = await lockEtiquetaTamanosActivos(tx, session.tenantId);
    if (!(await lockEtiquetaTamano(tx, session.tenantId, input.id))) throw new NotFoundError(NO_ENCONTRADO_MESSAGE);

    const actual = await getEtiquetaTamano(tx, session.tenantId, input.id);
    if (!actual) throw new NotFoundError(NO_ENCONTRADO_MESSAGE);
    if (!actual.activo) throw new DomainError("Este tamaño ya está dado de baja.");
    if (dejaSinTamanoActivo(activos, input.id)) throw new DomainError(ULTIMO_ACTIVO_MESSAGE);

    await cambiarActivoEtiquetaTamano(tx, session.tenantId, input.id, false);

    return {
      output: { id: input.id },
      audit: { entidadId: input.id, motivo: input.motivo, valorAnterior: { activo: true }, valorNuevo: { activo: false } },
    };
  },
});

export async function darDeBajaEtiquetaTamano(input: DarDeBajaEtiquetaTamanoInput): Promise<{ id: string }> {
  return darDeBajaEtiquetaTamanoCommand.execute(input);
}
