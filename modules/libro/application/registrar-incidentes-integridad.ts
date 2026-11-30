/**
 * Persists chain verification results as integrity incidents (openspec/changes/incidentes-integridad-plataforma).
 * Runs after the banner is built and never throws so the layout is unaffected.
 */
import { z } from "zod";
import { unstable_rethrow } from "next/navigation";
import { defineCommand } from "@/shared/usecase";
import { getLogger } from "@/shared/logging/logger";
import { invalidarResumenIntegridad } from "./resumen-integridad";
import type { VerificacionLibro } from "../domain/integridad";
import { registrarVerificacionLibro } from "../infrastructure/incidente-integridad-repository";

const MAX_LIBROS = 10;

const registrarIncidentesInput = z.object({
  libros: z
    .array(
      z.object({
        libroId: z.string().uuid(),
        quiebre: z.string().regex(/^\d+$/).nullable(),
      }),
    )
    .max(MAX_LIBROS),
});

export interface IncidenteAbierto {
  libroId: string;
  quiebre: string;
  incidenteId: string;
}

export interface RegistrarIncidentesOutput {
  tenantId: string;
  /** Only the ABIERTO transitions (a new incident); REPETIDO / CERRADO / SIN_CAMBIO are not reported. */
  abiertos: IncidenteAbierto[];
}

export const registrarIncidentesIntegridadCommand = defineCommand({
  name: "libro.integridad.registrarIncidentes",
  permiso: "libro.ver",
  input: registrarIncidentesInput,
  audit: {
    skip: true,
    reason: "System-detected integrity incident; the row itself is the record and the browsing user did not cause it",
  },
  handler: async ({ tx, session, input }): Promise<{ output: RegistrarIncidentesOutput }> => {
    const abiertos: IncidenteAbierto[] = [];
    for (const { libroId, quiebre } of input.libros) {
      const { transicion, incidenteId } = await registrarVerificacionLibro(tx, libroId, quiebre);
      if (transicion === "ABIERTO" && quiebre !== null && incidenteId !== null) abiertos.push({ libroId, quiebre, incidenteId });
    }
    return { output: { tenantId: session.tenantId, abiertos } };
  },
});

function logSeguro(nivel: "error" | "warn", campos: Record<string, unknown>, mensaje: string): void {
  try {
    getLogger()[nivel](campos, mensaje);
  } catch {
    // Logging itself unavailable: best effort, never break the page.
  }
}

/**
 * Fail-soft entry for the layout: rethrows Next control-flow errors (`cookies()` during prerender/redirects),
 * otherwise drops the cached summary so the next navigation verifies and retries registration.
 */
export async function registrarIncidentesIntegridad(verificacion: readonly VerificacionLibro[]): Promise<void> {
  if (verificacion.length === 0) return;
  try {
    const { tenantId, abiertos } = await registrarIncidentesIntegridadCommand.execute({
      libros: verificacion.map(({ libroId, quiebre }) => ({ libroId, quiebre })),
    });
    for (const abierto of abiertos) {
      const libroTipo = verificacion.find((v) => v.libroId === abierto.libroId)?.tipo;
      logSeguro("error", { tenantId, libroTipo, quiebre: abierto.quiebre, incidenteId: abierto.incidenteId }, "Libro integrity incident opened");
    }
  } catch (error) {
    unstable_rethrow(error);
    invalidarResumenIntegridad();
    logSeguro("warn", { err: error }, "Could not register libro integrity incidents");
  }
}
