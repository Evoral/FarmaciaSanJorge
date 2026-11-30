/**
 * State machine lives in `fsj.libro_incidente_registrar` (SECURITY INVOKER so RLS and app-role grants apply;
 * `openspec/specs/libro-recetario-y-contralor/spec.md` "Incidente de integridad").
 */
import type { Prisma } from "@/generated/prisma/client";

export type TransicionIncidente = "ABIERTO" | "REPETIDO" | "CERRADO" | "SIN_CAMBIO";

export interface ResultadoRegistroIncidente {
  transicion: TransicionIncidente;
  /** The incident touched (null only for SIN_CAMBIO). */
  incidenteId: string | null;
}

export async function registrarVerificacionLibro(tx: Prisma.TransactionClient, libroId: string, quiebre: string | null): Promise<ResultadoRegistroIncidente> {
  const rows = await tx.$queryRaw<{ transicion: TransicionIncidente; incidenteId: string | null }[]>`
    SELECT transicion, incidente_id::text AS "incidenteId"
    FROM fsj.libro_incidente_registrar(${libroId}::uuid, ${quiebre}::bigint)
  `;
  const fila = rows[0];
  if (!fila) throw new Error("registrarVerificacionLibro: no row returned");
  return fila;
}
