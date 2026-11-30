/** Receta's SISTEMA asientos that are neither ANULADO nor rectified (openspec/specs/libro-recetario-y-contralor/spec.md §1). Callers run this inside their own transaction. */
import type { Prisma } from "@/generated/prisma/client";
import { asientosEnEfectoDeReceta } from "../infrastructure/receta-coupling-repository";
import type { AsientoEnEfecto } from "../infrastructure/receta-coupling-repository";

export type { AsientoEnEfecto };

export async function listAsientosEnEfectoDeReceta(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<AsientoEnEfecto[]> {
  return asientosEnEfectoDeReceta(tx, tenantId, recetaId);
}
