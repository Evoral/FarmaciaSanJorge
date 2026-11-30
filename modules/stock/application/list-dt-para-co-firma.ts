/** Gated on `stock.ajuste.registrar` (not `dt.designar`) because the operator picking a DT is FAR/DT, not ADM. */
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { defineQuery } from "@/shared/usecase";
import { listDtVigentesParaCoFirma } from "../infrastructure/co-firma-repository";
import type { DtParaCoFirma } from "../infrastructure/co-firma-repository";

export const listDtParaCoFirmaQuery = defineQuery({
  name: "stock.ajuste.dtParaCoFirma",
  permiso: "stock.ajuste.registrar",
  input: z.object({}),
  handler: async ({ tx, session }) => listDtVigentesParaCoFirma(tx, session.tenantId),
});

export async function listDtParaCoFirma(): Promise<DtParaCoFirma[]> {
  return listDtParaCoFirmaQuery.execute({});
}

export async function listDtParaCoFirmaEnTx(tx: Prisma.TransactionClient, tenantId: string): Promise<DtParaCoFirma[]> {
  return listDtVigentesParaCoFirma(tx, tenantId);
}

export type { DtParaCoFirma };
