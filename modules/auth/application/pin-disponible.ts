/**
 * No two usuarios of a farmacia share a PIN (used to identify the acting empleado in a cuenta de sector).
 * PINs are salted argon2id hashes so there is no unique index; the new PIN is verified against all other hashes in parallel, and the error never reveals ownership.
 */
import type { Prisma } from "@/generated/prisma/client";
import { ValidationError } from "@/shared/errors";
import { verifyPassword } from "../domain/password";
import { loadPinHashesDeOtros } from "../infrastructure/usuario-repository";

export const MENSAJE_PIN_NO_DISPONIBLE = "Ese PIN no se puede usar. Elegí otro.";

export async function assertPinDisponible(tx: Prisma.TransactionClient, tenantId: string, usuarioId: string, pin: string): Promise<void> {
  const hashes = await loadPinHashesDeOtros(tx, tenantId, usuarioId);
  const coincidencias = await Promise.all(hashes.map((hash) => verifyPassword(hash, pin)));
  if (coincidencias.some(Boolean)) {
    throw new ValidationError(MENSAJE_PIN_NO_DISPONIBLE, { fields: ["pin"] });
  }
}
