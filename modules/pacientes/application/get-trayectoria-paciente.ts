/**
 * Trayectoria query (openspec/specs/trayectoria-paciente/spec.md). Ley 25.326: never log or expose in URLs.
 * Optional blocks use `can()` instead of nested `defineQuery` calls because `defineQuery` logs `ACCESO_DENEGADO` on denial.
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { can } from "@/shared/auth/authorize";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { uuid } from "@/shared/validation";
import { PAGE_MAX_TRAYECTORIA, PAGE_SIZE_TRAYECTORIA, armarTrayectoria } from "../domain/trayectoria";
import type { AccesoTrayectoria, TrayectoriaPaciente } from "../domain/trayectoria";
import { getTrayectoriaCruda } from "../infrastructure/trayectoria-repository";

export type { TrayectoriaPaciente };

const getTrayectoriaPacienteInput = z.object({
  pacienteId: uuid,
  page: z.number().int().min(1).max(PAGE_MAX_TRAYECTORIA).default(1),
});

export type GetTrayectoriaPacienteInput = z.input<typeof getTrayectoriaPacienteInput>;

export function accesoTrayectoria(session: AuthenticatedSession): AccesoTrayectoria {
  return {
    presupuesto: can(session, "cotizaciones.ver"),
    preparacion: can(session, "preparaciones.iniciar"),
    libro: can(session, "libro.ver"),
    archivo: can(session, "archivo.lotes.gestionar"),
    linkReceta: can(session, "recetas.crear"),
    linkEntrega: can(session, "entregas.registrar"),
  };
}

export const getTrayectoriaPacienteQuery = defineQuery({
  name: "pacientes.trayectoria",
  permiso: "pacientes.gestionar",
  input: getTrayectoriaPacienteInput,
  handler: async ({ tx, session, input }): Promise<TrayectoriaPaciente | null> => {
    const acceso = accesoTrayectoria(session);
    const cruda = await getTrayectoriaCruda(tx, session.tenantId, input.pacienteId, input.page, PAGE_SIZE_TRAYECTORIA, acceso);
    return cruda ? armarTrayectoria(cruda, acceso) : null;
  },
});

export async function getTrayectoriaPaciente(input: GetTrayectoriaPacienteInput): Promise<TrayectoriaPaciente | null> {
  return getTrayectoriaPacienteQuery.execute(input);
}
