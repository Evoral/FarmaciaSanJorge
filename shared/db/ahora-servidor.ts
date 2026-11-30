/**
 * Server-side `now()` so versioned rows share one exact tx-start instant
 * (no gap or overlap) and use server time, never client time.
 */
import type { Prisma } from "@/generated/prisma/client";

export async function ahoraServidor(tx: Prisma.TransactionClient): Promise<Date> {
  const rows = await tx.$queryRaw<{ ahora: Date }[]>`SELECT now() AS ahora`;
  if (!rows[0]) throw new Error("ahoraServidor: SELECT now() returned no row");
  return rows[0].ahora;
}
