/**
 * DT co-firma for a pesada real outside tolerance (openspec/specs/pesada-real/spec.md);
 * failed attempts are audited and count toward DT lockout in `verificarCoFirmaDtEnTx`.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { DomainError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { verificarCoFirmaDtEnTx } from "@/modules/stock/application/verificar-co-firma-dt";
import type { CoFirmaPesadaInput } from "./confirmar-preparacion";

export const verificarCoFirmaPesadaCommand = defineCommand({
  name: "preparaciones.pesada.verificarCoFirmaDt",
  permiso: "preparaciones.confirmar",
  input: z.object({ dtUsuarioId: uuid, password: z.string().min(1) }),
  audit: { skip: true, reason: "Audits CONDITIONALLY (failed attempts only) inside verificarCoFirmaDtEnTx -- see modules/stock/application/verificar-co-firma-dt.ts." },
  handler: async ({ tx, session, input }) => ({ output: await verificarCoFirmaDtEnTx(tx, session, input) }),
});

/** Returns the verified DT id, or `undefined` when no co-firma was sent; a co-firma sent for an in-tolerance pesada is ignored. */
export async function autorizacionDePesadaReal(input: CoFirmaPesadaInput): Promise<string | undefined> {
  if (!input.dtUsuarioId && !input.dtPassword) return undefined;
  if (!input.dtUsuarioId || !input.dtPassword) {
    throw new DomainError("Para la co-firma elegí el Director Técnico e ingresá su contraseña.", { fields: ["dtUsuarioId", "dtPassword"] });
  }
  const coFirma = await verificarCoFirmaPesadaCommand.execute({ dtUsuarioId: input.dtUsuarioId, password: input.dtPassword });
  if (!coFirma.ok) throw new DomainError(coFirma.message, { fields: ["dtPassword"] });
  return coFirma.dtUsuarioId;
}
