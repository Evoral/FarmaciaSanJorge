/**
 * Argon2id password hashing. `verifyPassword` always runs a real verification (falling back to a dummy hash when `hashValue` is `null`)
 * so unknown-email and wrong-password branches stay timing-indistinguishable.
 */
import { hash, verify } from "@node-rs/argon2";
import { randomBytes } from "node:crypto";

/** `argon2id` hash of `password`. Never call with an already-hashed value. */
export async function hashPassword(password: string): Promise<string> {
  return hash(password);
}

let dummyHashPromise: Promise<string> | null = null;

/** Lazily computed dummy argon2id hash of a random secret so `verify()` always has a well-formed hash to run against. */
function getDummyHash(): Promise<string> {
  dummyHashPromise ??= hash(randomBytes(32).toString("hex"));
  return dummyHashPromise;
}

/**
 * Verifies `password` against `hashValue`, or against a dummy hash when `null` so it never short-circuits;
 * malformed hashes return `false` instead of throwing.
 */
export async function verifyPassword(hashValue: string | null, password: string): Promise<boolean> {
  const target = hashValue ?? (await getDummyHash());
  try {
    return await verify(target, password);
  } catch {
    return false;
  }
}
