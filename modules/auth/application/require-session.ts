/**
 * Validates the session cookie and returns `AuthenticatedSession` or throws `AuthenticationError` / `PasosPendientesError`
 * (openspec/specs/contrasena-temporal/spec.md), blocking pages and use cases until pending steps resolve unless `permitirPasosPendientes` is set.
 * Unlike `proxy.ts` (optimistic UX redirect), this is the real authorization boundary.
 */
import { cache } from "react";
import { AuthenticationError, PasosPendientesError } from "@/shared/errors";
import type { AuthenticatedSession } from "../domain/session";
import { readSessionCookie } from "../infrastructure/cookie-store";
import { validateSession } from "./validate-session";

export interface RequireSessionOptions {
  /** Allow flows that resolve a pending step (temporary password change, mandatory PIN setup) to bypass the gate. */
  permitirPasosPendientes?: boolean;
}

/**
 * Memoized per request (`React.cache`); takes no args so object identity never defeats memoization.
 * Reflects the pre-mutation snapshot if the session is revoked or re-authenticated in the same request.
 */
const cargarSesion = cache(async function cargarSesion(): Promise<AuthenticatedSession> {
  const rawToken = await readSessionCookie();
  if (!rawToken) {
    throw new AuthenticationError("No hay una sesión iniciada. Iniciá sesión para continuar.");
  }

  const session = await validateSession(rawToken);
  if (!session) {
    throw new AuthenticationError("Tu sesión expiró o ya no es válida. Iniciá sesión nuevamente.");
  }

  return session;
});

export async function requireSession(options?: RequireSessionOptions): Promise<AuthenticatedSession> {
  const session = await cargarSesion();
  const paso = session.pasosPendientes?.[0];
  if (paso && !options?.permitirPasosPendientes) {
    throw new PasosPendientesError(paso);
  }
  return session;
}
