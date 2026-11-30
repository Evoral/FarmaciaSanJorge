/**
 * INV-G01: clears `fecha_baja`/`motivo_baja` after locking the row before reading state.
 * No CUIL/DNI uniqueness re-check needed because DB unique constraints held while the paciente was de baja.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { nonEmptyString, uuid } from "@/shared/validation";
import { cambiarBajaPaciente, getPacienteParaAccion, lockPacienteParaAccion } from "../infrastructure/paciente-repository";

const reactivarPacienteInput = z.object({
  id: uuid,
  motivo: nonEmptyString,
});

export type ReactivarPacienteInput = z.infer<typeof reactivarPacienteInput>;

export const reactivarPacienteCommand = defineCommand({
  name: "pacientes.reactivar",
  permiso: "pacientes.gestionar",
  input: reactivarPacienteInput,
  audit: { entidad: "paciente", accion: "REACTIVAR" },
  handler: async ({ tx, session, input }) => {
    const locked = await lockPacienteParaAccion(tx, session.tenantId, input.id);
    if (!locked) throw new NotFoundError("Paciente no encontrado.");

    const actual = await getPacienteParaAccion(tx, session.tenantId, input.id);
    if (!actual) throw new NotFoundError("Paciente no encontrado.");
    if (actual.fechaBaja === null) {
      throw new DomainError("Este paciente no está dado de baja.");
    }

    await cambiarBajaPaciente(tx, { tenantId: session.tenantId, id: input.id, fechaBaja: null, motivoBaja: null });

    return {
      output: { id: input.id },
      audit: {
        entidadId: input.id,
        motivo: input.motivo,
        valorAnterior: { fechaBaja: actual.fechaBaja.toISOString(), motivoBaja: actual.motivoBaja },
        valorNuevo: { fechaBaja: null, motivoBaja: null },
      },
    };
  },
});

export async function reactivarPaciente(input: ReactivarPacienteInput): Promise<{ id: string }> {
  return reactivarPacienteCommand.execute(input);
}
