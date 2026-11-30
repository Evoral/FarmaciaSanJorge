export const SESSION_COOKIE_NAME = "fsj_session";

export interface SessionCookieOptions {
  httpOnly: true;
  sameSite: "lax";
  secure: boolean;
  path: "/";
}

/** `secure` is true in production only -- `next dev`/tests run over plain HTTP, and `Secure` cookies are dropped by browsers on non-HTTPS origins. */
export function buildSessionCookieOptions(nodeEnv: string): SessionCookieOptions {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: nodeEnv === "production",
    path: "/",
  };
}

/**
 * Platform (superadmin) session cookie (openspec/specs/plataforma/spec.md P4).
 * Scoped to `/plataforma` so browsers never send it to pharmacy routes, and separate from `fsj_session` so login clears the other.
 */
export const PLATAFORMA_COOKIE_NAME = "fsj_plataforma";
export const PLATAFORMA_PATH = "/plataforma";

export interface PlataformaCookieOptions {
  httpOnly: true;
  sameSite: "lax";
  secure: boolean;
  path: typeof PLATAFORMA_PATH;
}

export function buildPlataformaCookieOptions(nodeEnv: string): PlataformaCookieOptions {
  return { httpOnly: true, sameSite: "lax", secure: nodeEnv === "production", path: PLATAFORMA_PATH };
}
