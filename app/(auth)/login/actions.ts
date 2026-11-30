"use server";

/**
 * Server Action for `/login`: never branches on why `login()` failed; relies on Next.js Server Actions' built-in
 * Origin/Host CSRF check.
 */
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { email as emailSchema, nonEmptyString } from "@/shared/validation";
import { login } from "@/modules/auth/application/login";
import { writeSessionCookie, clearSessionCookie } from "@/shared/auth/session";
import { writePlataformaCookie, clearPlataformaCookie, PLATAFORMA_PATH } from "@/shared/auth/plataforma";
import { rutaDelPaso } from "@/shared/auth/pasos";

export interface LoginFormState {
  message: string | null;
}

const loginInput = emailSchema;

async function requestMeta(): Promise<{ ip: string | null; userAgent: string | null }> {
  const list = await headers();
  const forwardedFor = list.get("x-forwarded-for");
  const ip = forwardedFor ? forwardedFor.split(",")[0]!.trim() : null;
  return { ip, userAgent: list.get("user-agent") };
}

export async function loginAction(_prevState: LoginFormState, formData: FormData): Promise<LoginFormState> {
  const emailResult = loginInput.safeParse(formData.get("email"));
  const passwordResult = nonEmptyString.safeParse(formData.get("password"));

  if (!emailResult.success || !passwordResult.success) {
    return { message: "Ingresá un email y una contraseña válidos." };
  }

  const { ip, userAgent } = await requestMeta();
  const result = await login(emailResult.data, passwordResult.data, ip, userAgent);

  if (!result.ok) {
    return { message: result.message };
  }

  // One browser never holds both kinds of session (openspec/specs/plataforma/spec.md, D6).
  // Outside any try/catch: redirect() works by throwing.
  if (result.tipo === "SUPERADMIN") {
    await clearSessionCookie();
    await writePlataformaCookie(result.rawToken, result.expiraEn);
    redirect(PLATAFORMA_PATH);
  }

  await clearPlataformaCookie();
  await writeSessionCookie(result.rawToken, result.expiraEn);
  redirect(result.pasoPendiente ? rutaDelPaso(result.pasoPendiente) : "/");
}
