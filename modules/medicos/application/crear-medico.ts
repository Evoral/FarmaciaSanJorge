import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import type { CommandHandlerArgs, CommandHandlerResult } from "@/shared/usecase";
import { ValidationError } from "@/shared/errors";
import { nonEmptyString, textoOpcional } from "@/shared/validation";
import { jurisdiccionMatricula, matriculaString } from "../domain/medico";
import { existeMatriculaVigente, insertMedico } from "../infrastructure/medico-repository";

export const crearMedicoInput = z.object({
  nombre: nonEmptyString,
  apellido: nonEmptyString,
  matricula: matriculaString,
  matriculaJurisdiccion: jurisdiccionMatricula,
  especialidad: textoOpcional(),
  telefono: textoOpcional(),
  direccionRegistrada: textoOpcional(),
  email: textoOpcional(),
});

export type CrearMedicoInput = z.infer<typeof crearMedicoInput>;
export type CrearMedicoWireInput = z.input<typeof crearMedicoInput>;

export async function crearMedicoHandler({ tx, session, input }: CommandHandlerArgs<CrearMedicoInput>): Promise<CommandHandlerResult<{ id: string }>> {
  if (await existeMatriculaVigente(tx, session.tenantId, input.matriculaJurisdiccion, input.matricula)) {
    throw new ValidationError("Ya existe un médico vigente con esa matrícula en esa jurisdicción.");
  }

  const nuevo = await insertMedico(tx, {
    tenantId: session.tenantId,
    nombre: input.nombre,
    apellido: input.apellido,
    matricula: input.matricula,
    matriculaJurisdiccion: input.matriculaJurisdiccion,
    especialidad: input.especialidad,
    telefono: input.telefono,
    direccionRegistrada: input.direccionRegistrada,
    email: input.email,
  });

  return {
    output: { id: nuevo.id },
    audit: {
      entidadId: nuevo.id,
      valorNuevo: {
        nombre: input.nombre,
        apellido: input.apellido,
        matricula: input.matricula,
        matriculaJurisdiccion: input.matriculaJurisdiccion,
        especialidad: input.especialidad,
        telefono: input.telefono,
        direccionRegistrada: input.direccionRegistrada,
        email: input.email,
      },
    },
  };
}

export const crearMedicoCommand = defineCommand({
  name: "medicos.crear",
  permiso: "medicos.gestionar",
  input: crearMedicoInput,
  audit: { entidad: "medico", accion: TipoAccion.CREAR },
  handler: crearMedicoHandler,
});

export async function crearMedico(input: CrearMedicoWireInput): Promise<{ id: string }> {
  return crearMedicoCommand.execute(input);
}
