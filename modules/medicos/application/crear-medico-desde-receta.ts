/**
 * Quick-create for the receta flow (openspec/specs/importacion-receta-pdf/spec.md "Permisos"):
 * separate command from `medicos.crear` so `recetas.crear` can create médicos without `medicos.gestionar`.
 */
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { crearMedicoHandler, crearMedicoInput } from "./crear-medico";
import type { CrearMedicoWireInput } from "./crear-medico";

export const crearMedicoDesdeRecetaCommand = defineCommand({
  name: "medicos.crear-desde-receta",
  permiso: "recetas.crear",
  input: crearMedicoInput,
  audit: { entidad: "medico", accion: TipoAccion.CREAR },
  handler: crearMedicoHandler,
});

export async function crearMedicoDesdeReceta(input: CrearMedicoWireInput): Promise<{ id: string }> {
  return crearMedicoDesdeRecetaCommand.execute(input);
}
