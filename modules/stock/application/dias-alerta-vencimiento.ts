/**
 * openspec/specs/reanalisis-partida/spec.md.
 * Exposed via application layer so other modules respect module boundaries.
 */
import type { Prisma } from "@/generated/prisma/client";
import { getDiasAlertaVencimiento } from "../infrastructure/referencias-repository";

export async function diasAlertaVencimientoEnTx(tx: Prisma.TransactionClient, tenantId: string): Promise<number> {
  return getDiasAlertaVencimiento(tx, tenantId);
}
