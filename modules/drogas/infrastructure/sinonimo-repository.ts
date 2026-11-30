/**
 * Prisma access to `fsj.droga_alias` (openspec/specs/sinonimos-droga/spec.md). DB owns hard rules
 * (vigente-only uniqueness, INV-DRG-002 exclusivity, INV-DRG-003 final removal, removal on droga baja).
 */
import type { Prisma } from "@/generated/prisma/client";

export interface SinonimoDroga {
  id: string;
  texto: string;
  creadoEn: Date;
}

export async function listSinonimosDeDroga(tx: Prisma.TransactionClient, tenantId: string, drogaId: string): Promise<SinonimoDroga[]> {
  return tx.drogaAlias.findMany({
    where: { tenantId, drogaId, fechaBaja: null },
    orderBy: [{ texto: "asc" }],
    select: { id: true, texto: true, creadoEn: true },
  });
}

export async function insertSinonimo(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; drogaId: string; texto: string; aliasNormalizado: string; creadoPorId: string },
): Promise<{ id: string }> {
  return tx.drogaAlias.create({ data: input, select: { id: true } });
}

/** Soft delete; `false` if already removed concurrently. */
export async function quitarSinonimo(tx: Prisma.TransactionClient, tenantId: string, id: string, fechaBaja: Date): Promise<boolean> {
  const result = await tx.drogaAlias.updateMany({ where: { id, tenantId, fechaBaja: null }, data: { fechaBaja } });
  return result.count === 1;
}
