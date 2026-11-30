/**
 * `defineQuery` takes one permiso, so `entregas.registrar` OR `repartidores.gestionar` (openspec/specs/envios-repartidores/spec.md)
 * is split into two queries over the same handler.
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import type { QueryHandlerArgs } from "@/shared/usecase";
import { can } from "@/shared/auth/authorize";
import { requireSession } from "@/shared/auth/session";
import type { RepartidorOpcion } from "../domain/repartidor";
import { buscarRepartidores as buscarRepartidoresRepo } from "../infrastructure/repartidor-repository";

export const BUSCAR_REPARTIDORES_LIMIT = 20;

/** `soloActivos` defaults to `true`; callers rendering historical hojas de envíos opt out to include inactive repartidores. */
export const buscarRepartidoresInput = z
  .object({
    texto: z.string().trim().max(100).default(""),
    soloActivos: z.boolean().default(true),
  })
  .strict();

export type BuscarRepartidoresInput = z.input<typeof buscarRepartidoresInput>;

type Parsed = z.output<typeof buscarRepartidoresInput>;

async function handler({ tx, session, input }: QueryHandlerArgs<Parsed>): Promise<RepartidorOpcion[]> {
  return buscarRepartidoresRepo(tx, { tenantId: session.tenantId, texto: input.texto, soloActivos: input.soloActivos, limit: BUSCAR_REPARTIDORES_LIMIT });
}

export const buscarRepartidoresQuery = defineQuery({
  name: "repartidores.buscar",
  permiso: "entregas.registrar",
  input: buscarRepartidoresInput,
  handler,
});

/** ADMINISTRADOR holds `repartidores.gestionar` without `entregas.registrar`. */
export const buscarRepartidoresGestionQuery = defineQuery({
  name: "repartidores.buscarGestion",
  permiso: "repartidores.gestionar",
  input: buscarRepartidoresInput,
  handler,
});

export async function buscarRepartidores(input: BuscarRepartidoresInput): Promise<RepartidorOpcion[]> {
  const session = await requireSession();
  // Neither permiso: fall back so the query pipeline audits and rejects.
  const query = !can(session, "entregas.registrar") && can(session, "repartidores.gestionar") ? buscarRepartidoresGestionQuery : buscarRepartidoresQuery;
  return query.execute(input);
}
