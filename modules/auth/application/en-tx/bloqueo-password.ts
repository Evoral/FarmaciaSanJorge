import type { Prisma } from "@/generated/prisma/client";
import { recordLoginFailure, resetPasswordLockout, type PoliticaBloqueo } from "../../infrastructure/usuario-repository";

export type { PoliticaBloqueo };

/**
 * In-transaction password-lockout update for non-login password checks (co-firma, firma, destrucción).
 * Caller's `defineCommand` owns the transaction and authorization; does not update `ultimoAcceso`.
 */
export async function registrarFallaPasswordEnTx(
  tx: Prisma.TransactionClient,
  usuarioId: string,
  politica: PoliticaBloqueo,
): Promise<number> {
  return recordLoginFailure(tx, usuarioId, politica);
}

export async function registrarExitoPasswordEnTx(tx: Prisma.TransactionClient, usuarioId: string): Promise<void> {
  await resetPasswordLockout(tx, usuarioId);
}
