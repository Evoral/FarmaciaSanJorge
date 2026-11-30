/** Public session facade over `modules/auth` so `shared/usecase.ts` and the app do not import `modules/*` directly. */
export { requireSession } from "@/modules/auth/application/require-session";
export { createSession } from "@/modules/auth/application/create-session";
export { validateSession } from "@/modules/auth/application/validate-session";
export { touchSession } from "@/modules/auth/application/touch-session";
export { revokeSession, revokeAllSessionsForUser } from "@/modules/auth/application/revoke-session";
export { readSessionCookie, writeSessionCookie, clearSessionCookie, SESSION_COOKIE_NAME } from "@/modules/auth/infrastructure/cookie-store";
/** Re-exported here so `shared/usecase.ts` stays decoupled from `modules/auth`. */
export { requireRecentReauth } from "@/modules/auth/domain/step-up";

export type { RequireSessionOptions } from "@/modules/auth/application/require-session";
export type { AuthenticatedSession, AuthenticatedUsuario } from "@/modules/auth/domain/session";
export type { CreateSessionResult } from "@/modules/auth/application/create-session";
