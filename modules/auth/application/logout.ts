/** Revokes the DB session row; clearing the cookie is left to the Server Action. */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { revokeSesion } from "../infrastructure/session-repository";

export const logoutCommand = defineCommand({
  name: "auth.logout",
  permiso: "auth.logout",
  // Leaving must always be possible, even with a password/PIN step pending.
  permitirPasosPendientes: true,
  input: z.object({}),
  audit: { skip: true, reason: "Routine session revocation is not an M02-audited event (plan §14); revocada_en is its own record." },
  handler: async ({ tx, session }) => {
    await revokeSesion(tx, session.sesionId, new Date());
    return { output: null };
  },
});

export async function logout(): Promise<void> {
  await logoutCommand.execute({});
}
