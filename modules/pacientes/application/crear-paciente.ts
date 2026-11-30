/** Health-adjacent data: never log paciente fields; `audit` writes are restricted to `auditoria.ver`. */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import type { CommandHandlerArgs, CommandHandlerResult } from "@/shared/usecase";
import { ValidationError } from "@/shared/errors";
import { nonEmptyString } from "@/shared/validation";
import { cuilOpcional, dniObligatorio, dniOpcional, domicilioOpcional } from "../domain/paciente";
import { existeCuil, existeDni, insertPaciente } from "../infrastructure/paciente-repository";

const textoOpcional = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null));

const fechaOpcional = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((value, ctx) => {
    if (!value || value.length === 0) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      ctx.addIssue({ code: "custom", message: "Fecha de nacimiento inválida." });
      return z.NEVER;
    }
    return date;
  });

export const crearPacienteInput = z.object({
  nombre: nonEmptyString,
  apellido: nonEmptyString,
  cuil: cuilOpcional,
  dni: dniOpcional,
  telefono: textoOpcional,
  email: textoOpcional,
  fechaNacimiento: fechaOpcional,
  nroCredencial: textoOpcional,
  sexo: textoOpcional,
  /** Cliente domicilio (openspec/specs/domicilios/spec.md); receta import sends the document's value. */
  domicilio: domicilioOpcional,
});

export type CrearPacienteInput = z.infer<typeof crearPacienteInput>;
export type CrearPacienteWireInput = z.input<typeof crearPacienteInput>;

/** DNI is mandatory on manual alta (openspec/specs/dni-obligatorio/spec.md); `crearPacienteInput` keeps it optional for edición and receta import. */
export const altaPacienteInput = crearPacienteInput.extend({ dni: dniObligatorio });

/**
 * Only `pacientes.crear` may record WhatsApp consent (openspec/specs/pacientes-recurrentes/spec.md).
 * Kept separate from `crearPacienteInput` so `recetas.crear` / PDF import cannot set an opt-in via extra keys.
 */
export const crearPacienteConConsentimientoInput = altaPacienteInput.extend({
  aceptaRecordatoriosWhatsapp: z.boolean().default(false),
  /** Domicilio de entrega is set from the ficha only, never from the receta flow (openspec/specs/domicilios/spec.md). */
  domicilioEntrega: domicilioOpcional,
});

export type CrearPacienteConConsentimientoInput = z.infer<typeof crearPacienteConConsentimientoInput>;
export type CrearPacienteConConsentimientoWireInput = z.input<typeof crearPacienteConConsentimientoInput>;

/** Shared by receta quick-create and PDF import; always forces WhatsApp consent to `false`. */
export async function crearPacienteHandler(args: CommandHandlerArgs<CrearPacienteInput>): Promise<CommandHandlerResult<{ id: string }>> {
  return crearPacienteConConsentimiento(args, false, null);
}

async function crearPacienteConConsentimiento(
  { tx, session, input }: CommandHandlerArgs<CrearPacienteInput>,
  aceptaRecordatoriosWhatsapp: boolean,
  domicilioEntrega: string | null,
): Promise<CommandHandlerResult<{ id: string }>> {
  if (input.cuil && (await existeCuil(tx, session.tenantId, input.cuil))) {
    throw new ValidationError("Ya existe un paciente con ese CUIL.");
  }
  if (input.dni && (await existeDni(tx, session.tenantId, input.dni))) {
    throw new ValidationError("Ya existe un paciente con ese DNI.", { fields: ["dni"] });
  }

  const nuevo = await insertPaciente(tx, {
    tenantId: session.tenantId,
    nombre: input.nombre,
    apellido: input.apellido,
    cuil: input.cuil,
    dni: input.dni,
    telefono: input.telefono,
    email: input.email,
    fechaNacimiento: input.fechaNacimiento,
    nroCredencial: input.nroCredencial,
    sexo: input.sexo,
    aceptaRecordatoriosWhatsapp,
    domicilio: input.domicilio ?? null,
    domicilioEntrega,
  });

  return {
    output: { id: nuevo.id },
    audit: {
      entidadId: nuevo.id,
      valorNuevo: {
        nombre: input.nombre,
        apellido: input.apellido,
        cuil: input.cuil,
        dni: input.dni,
        telefono: input.telefono,
        email: input.email,
        fechaNacimiento: input.fechaNacimiento ? input.fechaNacimiento.toISOString() : null,
        nroCredencial: input.nroCredencial,
        sexo: input.sexo,
        aceptaRecordatoriosWhatsapp,
        domicilio: input.domicilio ?? null,
        domicilioEntrega,
      },
    },
  };
}

export const crearPacienteCommand = defineCommand({
  name: "pacientes.crear",
  permiso: "pacientes.gestionar",
  input: crearPacienteConConsentimientoInput,
  audit: { entidad: "paciente", accion: TipoAccion.CREAR },
  handler: (args) => crearPacienteConConsentimiento(args, args.input.aceptaRecordatoriosWhatsapp, args.input.domicilioEntrega ?? null),
});

export async function crearPaciente(input: CrearPacienteConConsentimientoWireInput): Promise<{ id: string }> {
  return crearPacienteCommand.execute(input);
}
