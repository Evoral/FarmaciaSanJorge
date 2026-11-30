/**
 * openspec/specs/reanalisis-partida/spec.md.
 * Returns `{ ok: false }` instead of throwing so lockout and failure audit commit.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { verificarCoFirmaDtEnTx } from "./verificar-co-firma-dt";

export const verificarPasswordDtPartidaCommand = defineCommand({
  name: "stock.partida.verificarPasswordDt",
  permiso: "stock.ajuste.autorizar",
  input: z.object({ password: z.string().min(1, "Ingresá tu contraseña.") }),
  audit: { skip: true, reason: "Audits CONDITIONALLY (failed attempts only) inside verificarCoFirmaDtEnTx -- see ./verificar-co-firma-dt.ts." },
  handler: async ({ tx, session, input }) => ({
    output: await verificarCoFirmaDtEnTx(tx, session, { dtUsuarioId: session.usuario.id, password: input.password }),
  }),
});
