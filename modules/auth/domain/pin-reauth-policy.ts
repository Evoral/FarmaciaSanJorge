/**
 * Pure decision table for a PIN step-up attempt. Unlike login, this concerns an already-authenticated
 * session's own usuario, so `reautenticar.ts` maps each rejection to its own message.
 */

export type PinReauthDecision = "NO_PIN" | "BLOCKED" | "WRONG_PIN" | "OK";

export interface PinReauthDecisionInput {
  pinHash: string | null;
  pinBloqueado: boolean;
  /** Always computed by the caller (using the dummy-hash fallback when `null` or blocked) so branches don't leak timing. */
  pinMatches: boolean;
}

/** Checked in order: no PIN, then blocked (rejected even if `pinMatches` is true), then wrong PIN. */
export function decidePinReauth(input: PinReauthDecisionInput): PinReauthDecision {
  if (!input.pinHash) return "NO_PIN";
  if (input.pinBloqueado) return "BLOCKED";
  if (!input.pinMatches) return "WRONG_PIN";
  return "OK";
}
