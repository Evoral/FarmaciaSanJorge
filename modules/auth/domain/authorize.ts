import { AuthorizationError } from "@/shared/errors";
import type { AuthenticatedSession } from "./session";
import type { Permiso } from "./permisos";

/** Non-throwing check, for hiding UI. Never a substitute for `authorize` on the server. */
export function can(session: AuthenticatedSession, permiso: Permiso): boolean {
  return session.permisos.has(permiso);
}

/** Throws `AuthorizationError` if `session` lacks `permiso`. The permission code stays in server logs only (`shared/errors#toSafeError` hides it from clients). */
export function authorize(session: AuthenticatedSession, permiso: Permiso): void {
  if (!can(session, permiso)) {
    throw new AuthorizationError(`Session lacks required permission: ${permiso}`);
  }
}
