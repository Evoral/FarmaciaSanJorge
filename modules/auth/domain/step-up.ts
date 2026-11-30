import { StepUpRequiredError } from "@/shared/errors";
import type { AuthenticatedSession } from "./session";

export function isReauthRecent(reautenticadaEn: Date | null, maxAgeMinutes: number, now: Date): boolean {
  if (reautenticadaEn === null) return false;
  return now.getTime() - reautenticadaEn.getTime() <= maxAgeMinutes * 60 * 1000;
}

/** Throws `StepUpRequiredError` (distinct from auth/authz errors so the UI can show `ReauthPrompt`) unless `reautenticadaEn` is within `maxAgeMinutes`. */
export function requireRecentReauth(session: AuthenticatedSession, maxAgeMinutes: number, now: Date = new Date()): void {
  if (!isReauthRecent(session.reautenticadaEn, maxAgeMinutes, now)) {
    throw new StepUpRequiredError();
  }
}
