/**
 * Platform guard (openspec/specs/plataforma/spec.md P6). Fails closed on missing/dead session or any error; memoized per request (`React.cache`).
 * Lifecycle is checked in SQL (`fsj.plataforma_validar_sesion`), and every platform SQL function re-validates the token hash.
 */
import { cache } from "react";
import { unstable_rethrow } from "next/navigation";
import { AuthenticationError } from "@/shared/errors";
import { withPlatformTransaction } from "@/shared/db/transaction";
import { getLogger } from "@/shared/logging/logger";
import { getRequestContext } from "@/shared/audit/request-context";
import { hashToken } from "../domain/token";
import type { SuperAdminSession } from "../domain/session-plataforma";
import { readPlataformaCookie, clearPlataformaCookie } from "../infrastructure/cookie-store";
import { validarSesionPlataforma, cerrarSesionPlataforma } from "../infrastructure/superadmin-repository";

export const superAdminActual = cache(async function superAdminActual(): Promise<SuperAdminSession | null> {
  try {
    const rawToken = await readPlataformaCookie();
    if (!rawToken) return null;
    const tokenHash = hashToken(rawToken);
    const identidad = await withPlatformTransaction((tx) => validarSesionPlataforma(tx, tokenHash));
    return identidad ? { ...identidad, tokenHash } : null;
  } catch (error) {
    // `cookies()` throws during prerender to mark a route dynamic; rethrow Next's own errors so `next build` doesn't swallow them.
    unstable_rethrow(error);
    getLogger().error({ err: error }, "plataforma: session validation failed, treated as no session");
    return null;
  }
});

export async function requireSuperAdmin(): Promise<SuperAdminSession> {
  const sesion = await superAdminActual();
  if (!sesion) {
    throw new AuthenticationError("Tu sesión de plataforma no es válida o expiró. Iniciá sesión nuevamente.");
  }
  return sesion;
}

/** Revokes the platform session and expires the cookie; never fails for a dead session. */
export async function logoutPlataforma(): Promise<void> {
  const rawToken = await readPlataformaCookie();
  if (rawToken) {
    const { ip, requestId } = await getRequestContext();
    await withPlatformTransaction((tx) => cerrarSesionPlataforma(tx, hashToken(rawToken), { ip, userAgent: null, requestId }));
  }
  await clearPlataformaCookie();
}
