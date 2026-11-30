import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { uuid } from "@/shared/validation";
import { getMedicoParaAccion } from "../infrastructure/medico-repository";
import type { MedicoParaAccion } from "../infrastructure/medico-repository";

const getMedicoInput = z.object({ id: uuid });

export const getMedicoQuery = defineQuery({
  name: "medicos.ver",
  permiso: "medicos.gestionar",
  input: getMedicoInput,
  handler: async ({ tx, session, input }) => getMedicoParaAccion(tx, session.tenantId, input.id),
});

export async function getMedico(id: string): Promise<MedicoParaAccion | null> {
  return getMedicoQuery.execute({ id });
}
