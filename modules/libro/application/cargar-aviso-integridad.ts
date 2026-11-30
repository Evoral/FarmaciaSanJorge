/**
 * Integrity banner check (openspec/changes/incidentes-integridad-plataforma). Cached in memory so navigation
 * doesn't re-walk the chain; runs before incident registration without `after()`, which throws with `cookies()` in Server Components.
 */
import { unstable_rethrow } from "next/navigation";
import { can } from "@/shared/auth/authorize";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { getLogger } from "@/shared/logging/logger";
import { resumenIntegridadConVerificacion, type LibroQuebrado } from "./resumen-integridad";
import { registrarIncidentesIntegridad } from "./registrar-incidentes-integridad";
import type { VerificacionLibro } from "../domain/integridad";

function logSeguro(mensaje: string, error: unknown): void {
  try {
    getLogger().error({ error }, mensaje);
  } catch {
    // Logging itself unavailable: the banner is best effort, never break the page.
  }
}

export async function cargarAvisoIntegridad(session: AuthenticatedSession): Promise<LibroQuebrado[]> {
  if (!can(session, "libro.ver")) return [];

  let librosQuebrados: LibroQuebrado[] = [];
  let verificacion: VerificacionLibro[] | null = null;
  try {
    const resumen = await resumenIntegridadConVerificacion();
    librosQuebrados = resumen.quebrados;
    verificacion = resumen.verificacion;
  } catch (error) {
    unstable_rethrow(error);
    logSeguro("Failed to load libro integridad banner summary", error);
  }
  if (verificacion) {
    try {
      await registrarIncidentesIntegridad(verificacion);
    } catch (error) {
      unstable_rethrow(error);
      logSeguro("Failed to register libro integrity incidents", error);
    }
  }
  return librosQuebrados;
}
