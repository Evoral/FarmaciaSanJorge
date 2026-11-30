/**
 * Past etiquetas are unaffected (PDFs are rendered on demand); measures must fit the sheet (`openspec/specs/hoja-etiquetas/spec.md` R5).
 * Locks the row before reading to prevent concurrent edit/baja races.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { NotFoundError, ValidationError } from "@/shared/errors";
import { nonEmptyString, uuid } from "@/shared/validation";
import { NOMBRE_MAX_LENGTH } from "../domain/etiqueta-tamano";
import { getEtiquetaHoja, lockEtiquetaHojaCompartida } from "../infrastructure/etiqueta-hoja-repository";
import { existeNombre, getEtiquetaTamano, lockEtiquetaTamano, updateEtiquetaTamanoDatos } from "../infrastructure/etiqueta-tamano-repository";
import { NOMBRE_DUPLICADO_MESSAGE } from "./crear-etiqueta-tamano";
import { exigirQueEntreEnHoja } from "./entra-en-hoja";
import { medidaMmInput } from "./medida-mm";

export const editarEtiquetaTamanoInput = z
  .object({
    id: uuid,
    nombre: nonEmptyString.max(NOMBRE_MAX_LENGTH, `El nombre no puede superar los ${NOMBRE_MAX_LENGTH} caracteres.`),
    anchoMm: medidaMmInput,
    altoMm: medidaMmInput,
  })
  .strict();

/** Pre-parse shape (raw `FormData` strings). */
export interface EditarEtiquetaTamanoInput {
  id: string;
  nombre: string;
  anchoMm: string;
  altoMm: string;
}

export const NO_ENCONTRADO_MESSAGE = "Tamaño de etiqueta no encontrado.";

export const editarEtiquetaTamanoCommand = defineCommand({
  name: "etiquetaTamanos.editar",
  permiso: "config.editar",
  input: editarEtiquetaTamanoInput,
  audit: { entidad: "etiqueta_tamano", accion: "MODIFICAR" },
  handler: async ({ tx, session, input }) => {
    if (!(await lockEtiquetaTamano(tx, session.tenantId, input.id))) throw new NotFoundError(NO_ENCONTRADO_MESSAGE);

    const actual = await getEtiquetaTamano(tx, session.tenantId, input.id);
    if (!actual) throw new NotFoundError(NO_ENCONTRADO_MESSAGE);

    if (input.nombre.toLowerCase() !== actual.nombre.toLowerCase() && (await existeNombre(tx, session.tenantId, input.nombre, input.id))) {
      throw new ValidationError(NOMBRE_DUPLICADO_MESSAGE, { fields: ["nombre"] });
    }

    await lockEtiquetaHojaCompartida(tx, session.tenantId);
    exigirQueEntreEnHoja(await getEtiquetaHoja(tx, session.tenantId), input);

    await updateEtiquetaTamanoDatos(tx, session.tenantId, input.id, { nombre: input.nombre, anchoMm: input.anchoMm, altoMm: input.altoMm });

    return {
      output: { id: input.id },
      audit: {
        entidadId: input.id,
        valorAnterior: { nombre: actual.nombre, anchoMm: actual.anchoMm, altoMm: actual.altoMm },
        valorNuevo: { nombre: input.nombre, anchoMm: input.anchoMm, altoMm: input.altoMm },
      },
    };
  },
});

export async function editarEtiquetaTamano(input: EditarEtiquetaTamanoInput): Promise<{ id: string }> {
  return editarEtiquetaTamanoCommand.execute(input);
}
