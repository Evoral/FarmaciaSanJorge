/**
 * Reads a droga's fórmula (openspec/changes/lotes-elaborados EL3). `formulasDeDrogasEnTx` runs inside a caller's
 * transaction (no separate use case).
 */
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { defineQuery } from "@/shared/usecase";
import { uuid } from "@/shared/validation";
import { formulasQueUsan, getFormulasDeDrogas, type FormulaLeida } from "../infrastructure/formula-repository";

export type { FormulaLeida };

export async function formulasDeDrogasEnTx(tx: Prisma.TransactionClient, tenantId: string, drogaIds: readonly string[]): Promise<Map<string, FormulaLeida>> {
  return getFormulasDeDrogas(tx, tenantId, drogaIds);
}

export interface FormulaDeDroga {
  formula: FormulaLeida | null;
  /** Names of the drogas whose fórmula uses this one: then it cannot have its own (one level, INV-EL5). */
  esComponenteDe: string[];
}

export const verFormulaQuery = defineQuery({
  name: "drogas.formula.ver",
  permiso: "drogas.editar",
  input: z.object({ drogaId: uuid }),
  handler: async ({ tx, session, input }): Promise<FormulaDeDroga> => {
    const formulas = await getFormulasDeDrogas(tx, session.tenantId, [input.drogaId]);
    return { formula: formulas.get(input.drogaId) ?? null, esComponenteDe: await formulasQueUsan(tx, session.tenantId, input.drogaId) };
  },
});

export async function verFormula(input: { drogaId: string }): Promise<FormulaDeDroga> {
  return verFormulaQuery.execute(input);
}
