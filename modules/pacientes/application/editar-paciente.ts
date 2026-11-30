/**
 * Acquires a row lock before reading state and uses compare-and-swap (`versionMatches`)
 * so concurrent baja, reactivación, or edit is detected as a conflict. Never log paciente fields.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { ConflictError, NotFoundError, ValidationError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { domicilioOpcional } from "../domain/paciente";
import { existeCuil, existeDni, getPacienteParaAccion, lockPacienteParaAccion, updatePacienteDatos } from "../infrastructure/paciente-repository";
import type { PacienteParaAccion } from "../infrastructure/paciente-repository";
import { crearPacienteInput } from "./crear-paciente";

const editarPacienteInput = crearPacienteInput.extend({
  id: uuid,
  /** Required (no default): an omitted value must never silently revoke an existing consent. */
  aceptaRecordatoriosWhatsapp: z.boolean(),
  domicilioEntrega: domicilioOpcional,
  version: z.object({
    nombre: z.string(),
    apellido: z.string(),
    cuil: z.string().nullable(),
    dni: z.string().nullable(),
    telefono: z.string().nullable(),
    email: z.string().nullable(),
    fechaNacimiento: z.string().nullable(),
    nroCredencial: z.string().nullable(),
    sexo: z.string().nullable(),
    aceptaRecordatoriosWhatsapp: z.boolean(),
    // Defaulted to null so clients predating domicilio fields still pass version comparison.
    domicilio: z.string().nullable().default(null),
    domicilioEntrega: z.string().nullable().default(null),
  }),
});

export type EditarPacienteInput = z.infer<typeof editarPacienteInput>;
export type EditarPacienteWireInput = z.input<typeof editarPacienteInput>;

export const CONCURRENCY_MESSAGE = "El paciente fue modificado por otra persona, recargá.";

/** `fecha_nacimiento` is a DB `date` (no time): compare as `YYYY-MM-DD` to avoid spurious time-component diffs. */
function fechaToISODate(d: Date | null): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

function versionMatches(actual: PacienteParaAccion, version: EditarPacienteInput["version"]): boolean {
  return (
    actual.nombre === version.nombre &&
    actual.apellido === version.apellido &&
    actual.cuil === version.cuil &&
    actual.dni === version.dni &&
    actual.telefono === version.telefono &&
    actual.email === version.email &&
    fechaToISODate(actual.fechaNacimiento) === version.fechaNacimiento &&
    actual.nroCredencial === version.nroCredencial &&
    actual.sexo === version.sexo &&
    actual.aceptaRecordatoriosWhatsapp === version.aceptaRecordatoriosWhatsapp &&
    (actual.domicilio ?? null) === version.domicilio &&
    (actual.domicilioEntrega ?? null) === version.domicilioEntrega
  );
}

export const editarPacienteCommand = defineCommand({
  name: "pacientes.editar",
  permiso: "pacientes.gestionar",
  input: editarPacienteInput,
  audit: { entidad: "paciente", accion: "MODIFICAR" },
  handler: async ({ tx, session, input }) => {
    const locked = await lockPacienteParaAccion(tx, session.tenantId, input.id);
    if (!locked) throw new NotFoundError("Paciente no encontrado.");

    const actual = await getPacienteParaAccion(tx, session.tenantId, input.id);
    if (!actual) throw new NotFoundError("Paciente no encontrado.");

    if (actual.fechaBaja !== null) {
      throw new ConflictError(CONCURRENCY_MESSAGE);
    }

    if (!versionMatches(actual, input.version)) {
      throw new ConflictError(CONCURRENCY_MESSAGE);
    }

    if (input.cuil && input.cuil !== actual.cuil && (await existeCuil(tx, session.tenantId, input.cuil, input.id))) {
      throw new ValidationError("Ya existe un paciente con ese CUIL.");
    }
    // The DNI is what makes a paciente unique: once set it can be corrected, never removed.
    if (actual.dni && !input.dni) {
      throw new ValidationError("Ingresá el DNI del paciente.", { fields: ["dni"] });
    }
    if (input.dni && input.dni !== actual.dni && (await existeDni(tx, session.tenantId, input.dni, input.id))) {
      throw new ValidationError("Ya existe un paciente con ese DNI.", { fields: ["dni"] });
    }

    const nuevoValor = {
      nombre: input.nombre,
      apellido: input.apellido,
      cuil: input.cuil,
      dni: input.dni,
      telefono: input.telefono,
      email: input.email,
      fechaNacimiento: input.fechaNacimiento,
      nroCredencial: input.nroCredencial,
      sexo: input.sexo,
      aceptaRecordatoriosWhatsapp: input.aceptaRecordatoriosWhatsapp,
      domicilio: input.domicilio ?? null,
      domicilioEntrega: input.domicilioEntrega ?? null,
    };
    const valorAnterior = {
      nombre: actual.nombre,
      apellido: actual.apellido,
      cuil: actual.cuil,
      dni: actual.dni,
      telefono: actual.telefono,
      email: actual.email,
      fechaNacimiento: actual.fechaNacimiento,
      nroCredencial: actual.nroCredencial,
      sexo: actual.sexo,
      aceptaRecordatoriosWhatsapp: actual.aceptaRecordatoriosWhatsapp,
      domicilio: actual.domicilio,
      domicilioEntrega: actual.domicilioEntrega,
    };

    const updated = await updatePacienteDatos(tx, session.tenantId, { id: input.id, ...nuevoValor }, valorAnterior);
    if (!updated) throw new ConflictError(CONCURRENCY_MESSAGE);

    return {
      output: { id: input.id },
      audit: {
        entidadId: input.id,
        valorAnterior: { ...valorAnterior, fechaNacimiento: fechaToISODate(valorAnterior.fechaNacimiento) },
        valorNuevo: { ...nuevoValor, fechaNacimiento: fechaToISODate(nuevoValor.fechaNacimiento) },
      },
    };
  },
});

export async function editarPaciente(input: EditarPacienteWireInput): Promise<{ id: string }> {
  return editarPacienteCommand.execute(input);
}
