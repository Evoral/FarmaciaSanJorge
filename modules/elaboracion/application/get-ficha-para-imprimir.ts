import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { defineQuery } from "@/shared/usecase";
import { uuid } from "@/shared/validation";
import { NotFoundError } from "@/shared/errors";
import { getFichaParaImprimir as getFichaParaImprimirRepo } from "../infrastructure/ficha-queries";
import type { FichaParaImprimir } from "../infrastructure/ficha-queries";
import type { PesoFisico } from "@/modules/preparaciones/domain/excipiente-por-unidad";

export type { FichaParaImprimir };

const getFichaParaImprimirInput = z.object({ id: uuid });

export const getFichaParaImprimirQuery = defineQuery({
  name: "fichas.imprimir.datos",
  permiso: "fichas.imprimir",
  input: getFichaParaImprimirInput,
  handler: async ({ tx, session, input }) => getFichaParaImprimirEnTx(tx, session.tenantId, input.id),
});

export async function getFichaParaImprimirEnTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  id: string,
  pesosFisicos?: ReadonlyMap<number, PesoFisico>,
): Promise<FichaParaImprimir> {
  const ficha = await getFichaParaImprimirRepo(tx, tenantId, id, pesosFisicos);
  if (!ficha) throw new NotFoundError("Ficha técnica no encontrada.");
  return ficha;
}

export async function getFichaParaImprimir(id: string): Promise<FichaParaImprimir> {
  return getFichaParaImprimirQuery.execute({ id });
}
