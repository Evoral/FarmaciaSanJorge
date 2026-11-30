/**
 * Quick-create for the receta flow (openspec/specs/importacion-receta-pdf/spec.md "Permisos"):
 * allows `recetas.crear` to create a paciente without `pacientes.gestionar`, forcing WhatsApp consent to `false`.
 */
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { altaPacienteInput, crearPacienteHandler } from "./crear-paciente";
import type { CrearPacienteWireInput } from "./crear-paciente";

export const crearPacienteDesdeRecetaCommand = defineCommand({
  name: "pacientes.crear-desde-receta",
  permiso: "recetas.crear",
  input: altaPacienteInput,
  audit: { entidad: "paciente", accion: TipoAccion.CREAR },
  handler: crearPacienteHandler,
});

export async function crearPacienteDesdeReceta(input: CrearPacienteWireInput): Promise<{ id: string }> {
  return crearPacienteDesdeRecetaCommand.execute(input);
}
