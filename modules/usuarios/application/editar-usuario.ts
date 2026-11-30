/**
 * Edits personal data with optimistic concurrency (`version` CAS, since `fsj.usuario` has no version column).
 * Cuentas de sector (openspec/specs/cuentas-de-sector/spec.md) only edit name and email; apellido/DNI re-derive.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { ConflictError, NotFoundError, ValidationError } from "@/shared/errors";
import { email as emailSchema, nonEmptyString, textoOpcional, uuid } from "@/shared/validation";
import { dniValido, MENSAJE_DNI_INVALIDO, normalizarDni } from "@/shared/validation/dni";
import { identidadDeCuentaDeSector } from "../domain/cuenta-de-sector";
import { loadUsuarioParaAccion, existeEmail, existeDni, updateUsuarioDatosPersonales } from "../infrastructure/usuario-repository";

const editarUsuarioInput = z.object({
  id: uuid,
  nombre: nonEmptyString,
  apellido: z.string().trim().default(""),
  email: emailSchema,
  dni: z.string().trim().default(""),
  numeroMatricula: textoOpcional(100),
  version: z.object({
    nombre: z.string(),
    apellido: z.string(),
    email: z.string(),
    dni: z.string(),
    numeroMatricula: z.string().nullable(),
  }),
});

export type EditarUsuarioInput = z.input<typeof editarUsuarioInput>;

export const CONCURRENCY_MESSAGE = "El usuario fue modificado por otra persona, recargá.";

export const editarUsuarioCommand = defineCommand({
  name: "usuarios.editar",
  permiso: "usuarios.editar",
  input: editarUsuarioInput,
  audit: { entidad: "usuario", accion: "MODIFICAR" },
  handler: async ({ tx, session, input }) => {
    const actual = await loadUsuarioParaAccion(tx, session.tenantId, input.id);
    if (!actual) throw new NotFoundError("Usuario no encontrado.");

    if (
      actual.nombre !== input.version.nombre ||
      actual.apellido !== input.version.apellido ||
      actual.email !== input.version.email ||
      actual.dni !== input.version.dni ||
      (actual.numeroMatricula ?? null) !== (input.version.numeroMatricula ?? null)
    ) {
      throw new ConflictError(CONCURRENCY_MESSAGE);
    }

    const identidad = actual.esSector ? identidadDeCuentaDeSector(input.nombre) : { nombre: input.nombre, apellido: input.apellido, dni: normalizarDni(input.dni) };
    if (!identidad) {
      throw new ValidationError("El nombre del sector debe tener al menos una letra o un número.", { fields: ["nombre"] });
    }
    if (!actual.esSector) {
      const vacios = (["apellido", "dni"] as const).filter((campo) => !identidad[campo]);
      if (vacios.length > 0) throw new ValidationError("Este campo no puede estar vacío.", { fields: [...vacios] });
      if (!dniValido(identidad.dni)) throw new ValidationError(MENSAJE_DNI_INVALIDO, { fields: ["dni"] });
    }

    if (input.email !== actual.email && (await existeEmail(tx, input.email, input.id))) {
      throw new ValidationError("Ya existe un usuario con ese email.", { fields: ["email"] });
    }
    if (identidad.dni !== actual.dni && (await existeDni(tx, session.tenantId, identidad.dni, input.id))) {
      throw new ValidationError(actual.esSector ? "Ya existe una cuenta de sector con ese nombre." : "Ya existe un usuario con ese DNI en esta farmacia.", {
        fields: [actual.esSector ? "nombre" : "dni"],
      });
    }

    const numeroMatriculaNuevo = actual.esSector ? null : (input.numeroMatricula ?? null);
    const updated = await updateUsuarioDatosPersonales(
      tx,
      { id: input.id, nombre: identidad.nombre, apellido: identidad.apellido, email: input.email, dni: identidad.dni, numeroMatricula: numeroMatriculaNuevo },
      {
        nombre: actual.nombre,
        apellido: actual.apellido,
        email: actual.email,
        dni: actual.dni,
        numeroMatricula: actual.numeroMatricula,
      },
    );
    if (!updated) {
      throw new ConflictError(CONCURRENCY_MESSAGE);
    }

    return {
      output: { id: input.id },
      audit: {
        entidadId: input.id,
        valorAnterior: { nombre: actual.nombre, apellido: actual.apellido, email: actual.email, dni: actual.dni, numeroMatricula: actual.numeroMatricula },
        valorNuevo: { nombre: identidad.nombre, apellido: identidad.apellido, email: input.email, dni: identidad.dni, numeroMatricula: numeroMatriculaNuevo },
      },
    };
  },
});

export async function editarUsuario(input: EditarUsuarioInput): Promise<{ id: string }> {
  return editarUsuarioCommand.execute(input);
}
