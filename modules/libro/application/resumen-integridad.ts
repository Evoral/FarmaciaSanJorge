/**
 * In-memory cached chain check for the app-wide integrity aviso (`fsj.verificar_cadena` walks
 * every asiento, so it cannot run on every navigation). Dropped on re-anchor.
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { listLibrosAbiertos, verificarCadenaLibro } from "../infrastructure/asiento-repository";
import type { VerificacionLibro } from "../domain/integridad";

export interface LibroQuebrado {
  tipo: "RECETARIO" | "PSICOTROPICO" | "ESTUPEFACIENTE";
  primerQuiebreNumero: string;
}

export interface ResumenIntegridad {
  quebrados: LibroQuebrado[];
  /** Present only on cache miss; `null` on cache hit. */
  verificacion: VerificacionLibro[] | null;
}

const TTL_MS = 5 * 60 * 1000;
const cache = new Map<string, { at: number; quebrados: LibroQuebrado[] }>();

/** Called after a re-anchor so the aviso disappears at once instead of at the end of the TTL. */
export function invalidarResumenIntegridad(): void {
  cache.clear();
}

export const resumenIntegridadQuery = defineQuery({
  name: "libro.integridad.resumen",
  permiso: "libro.ver",
  input: z.object({}),
  handler: async ({ tx, session }): Promise<ResumenIntegridad> => {
    const hit = cache.get(session.tenantId);
    if (hit && Date.now() - hit.at < TTL_MS) return { quebrados: hit.quebrados, verificacion: null };

    const quebrados: LibroQuebrado[] = [];
    const verificacion: VerificacionLibro[] = [];
    for (const libro of await listLibrosAbiertos(tx, session.tenantId)) {
      const quiebre = await verificarCadenaLibro(tx, session.tenantId, libro.id);
      verificacion.push({ libroId: libro.id, tipo: libro.tipo, quiebre });
      if (quiebre !== null) quebrados.push({ tipo: libro.tipo, primerQuiebreNumero: quiebre });
    }
    cache.set(session.tenantId, { at: Date.now(), quebrados });
    return { quebrados, verificacion };
  },
});

export async function resumenIntegridad(): Promise<LibroQuebrado[]> {
  return (await resumenIntegridadQuery.execute({})).quebrados;
}

export async function resumenIntegridadConVerificacion(): Promise<ResumenIntegridad> {
  return resumenIntegridadQuery.execute({});
}
