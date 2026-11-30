import { cookies } from "next/headers";
import { getEnv } from "@/shared/env";
import { SESSION_COOKIE_NAME, PLATAFORMA_COOKIE_NAME, buildSessionCookieOptions, buildPlataformaCookieOptions } from "../domain/cookie-policy";

export { SESSION_COOKIE_NAME, PLATAFORMA_COOKIE_NAME };

function currentSessionCookieOptions() {
  return buildSessionCookieOptions(getEnv().NODE_ENV);
}

export async function readSessionCookie(): Promise<string | null> {
  const store = await cookies();
  return store.get(SESSION_COOKIE_NAME)?.value ?? null;
}

/** Must be called from a Server Function or Route Handler (cookies cannot be set while rendering). */
export async function writeSessionCookie(rawToken: string, expiraEn: Date): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, rawToken, {
    ...currentSessionCookieOptions(),
    expires: expiraEn,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE_NAME);
}

export async function readPlataformaCookie(): Promise<string | null> {
  const store = await cookies();
  return store.get(PLATAFORMA_COOKIE_NAME)?.value ?? null;
}

export async function writePlataformaCookie(rawToken: string, expiraEn: Date): Promise<void> {
  const store = await cookies();
  store.set(PLATAFORMA_COOKIE_NAME, rawToken, { ...buildPlataformaCookieOptions(getEnv().NODE_ENV), expires: expiraEn });
}

/** `delete(name)` would target `Path=/` and miss the `/plataforma` cookie, so it is overwritten with `maxAge: 0`. */
export async function clearPlataformaCookie(): Promise<void> {
  const store = await cookies();
  store.set(PLATAFORMA_COOKIE_NAME, "", { ...buildPlataformaCookieOptions(getEnv().NODE_ENV), maxAge: 0 });
}
