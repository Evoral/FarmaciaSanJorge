/** Kept separate from `readDrogasDisponibles` so that query keeps its exact shape (openspec/specs/sinonimos-droga/spec.md). */
import type { Prisma } from "@/generated/prisma/client";
import { listSinonimosVigentes } from "@/shared/db/busqueda-droga";

export async function readSinonimosDrogas(tx: Prisma.TransactionClient, tenantId: string): Promise<Record<string, string[]>> {
  return Object.fromEntries(await listSinonimosVigentes(tx, tenantId));
}
