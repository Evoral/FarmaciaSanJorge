/**
 * Adds a label size; case-insensitive name uniqueness is enforced by the DB unique index.
 * Size must fit the sheet at least once (`openspec/specs/hoja-etiquetas/spec.md` R5).
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { ValidationError } from "@/shared/errors";
import { nonEmptyString } from "@/shared/validation";
import { NOMBRE_MAX_LENGTH } from "../domain/etiqueta-tamano";
import { getEtiquetaHoja, lockEtiquetaHojaCompartida } from "../infrastructure/etiqueta-hoja-repository";
import { existeNombre, insertEtiquetaTamano } from "../infrastructure/etiqueta-tamano-repository";
import { exigirQueEntreEnHoja } from "./entra-en-hoja";
import { medidaMmInput } from "./medida-mm";

export const crearEtiquetaTamanoInput = z
  .object({
    nombre: nonEmptyString.max(NOMBRE_MAX_LENGTH, `El nombre no puede superar los ${NOMBRE_MAX_LENGTH} caracteres.`),
    anchoMm: medidaMmInput,
    altoMm: medidaMmInput,
  })
  .strict();

/** Pre-parse shape (raw `FormData` strings). */
export interface CrearEtiquetaTamanoInput {
  nombre: string;
  anchoMm: string;
  altoMm: string;
}

export const NOMBRE_DUPLICADO_MESSAGE = "Ya existe un tamaño con ese nombre.";

export const crearEtiquetaTamanoCommand = defineCommand({
  name: "etiquetaTamanos.crear",
  permiso: "config.editar",
  input: crearEtiquetaTamanoInput,
  audit: { entidad: "etiqueta_tamano", accion: TipoAccion.CREAR },
  handler: async ({ tx, session, input }) => {
    if (await existeNombre(tx, session.tenantId, input.nombre)) {
      throw new ValidationError(NOMBRE_DUPLICADO_MESSAGE, { fields: ["nombre"] });
    }

    await lockEtiquetaHojaCompartida(tx, session.tenantId);
    exigirQueEntreEnHoja(await getEtiquetaHoja(tx, session.tenantId), input);

    const nuevo = await insertEtiquetaTamano(tx, session.tenantId, input);

    return {
      output: { id: nuevo.id },
      audit: { entidadId: nuevo.id, valorNuevo: { nombre: input.nombre, anchoMm: input.anchoMm, altoMm: input.altoMm } },
    };
  },
});

export async function crearEtiquetaTamano(input: CrearEtiquetaTamanoInput): Promise<{ id: string }> {
  return crearEtiquetaTamanoCommand.execute(input);
}
