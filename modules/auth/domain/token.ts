/**
 * Opaque token generation and SHA-256 hashing: clients hold the raw token;
 * only `hashToken(raw)` is ever stored or queried in `fsj.sesion.token_hash`.
 */
import { randomBytes, createHash } from "node:crypto";

export const TOKEN_BYTE_LENGTH = 32;

export function generateOpaqueToken(): string {
  return randomBytes(TOKEN_BYTE_LENGTH).toString("base64url");
}

/** SHA-256 hex hash of a raw token. Fast hashing is safe here because tokens have 256 bits of entropy (unlike passwords). */
export function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}
