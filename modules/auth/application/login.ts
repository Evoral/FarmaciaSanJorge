/**
 * Runs outside `defineCommand` because no session exists yet when login creates the first one.
 * Always runs argon2 verification, collapses every rejection (unknown email, wrong password, inactive, locked)
 * to the same generic message, and pads every rejection/error to `AUTH_POLICY.loginFallidoMinimoMs` (fixed floor,
 * not random delay) to prevent account and timing enumeration.
 */
import { generateOpaqueToken, hashToken } from "../domain/token";
import { computeAbsoluteExpiry } from "../domain/session-policy";
import { verifyPassword } from "../domain/password";
import { decideLogin } from "../domain/login-policy";
import { resolveLoginByEmail, recordLoginSuccess, recordLoginFailure, loadPasosPendientes, tenantPuedeIniciarSesion } from "../infrastructure/usuario-repository";
import { insertSesionInTx } from "../infrastructure/session-repository";
import {
  resolveSuperadminLoginByEmail,
  iniciarSesionPlataforma,
  registrarLoginFallidoPlataforma,
  type SuperadminLoginCandidate,
} from "../infrastructure/superadmin-repository";
import { record as auditRecord, TipoAccion } from "@/shared/audit";
import { getRequestContext } from "@/shared/audit/request-context";
import { withPlatformTransaction, withTenantTransaction } from "@/shared/db/transaction";
import { InvariantViolationError } from "@/shared/errors";
import { AUTH_POLICY } from "@/shared/auth/policy";
import type { PasoPendiente } from "@/shared/auth/pasos";

/** Single generic message for every rejected login attempt -- never branch UI copy on `LoginDecision`. */
export const GENERIC_LOGIN_ERROR = "El email o la contraseña son incorrectos, o la cuenta no puede iniciar sesión en este momento.";

/** `tipo` selects the cookie (`fsj_session` vs `fsj_plataforma`, openspec/specs/plataforma/spec.md P3). Rejections never reveal which kind. */
export type LoginResult =
  | { ok: true; tipo: "USUARIO"; rawToken: string; expiraEn: Date; pasoPendiente: PasoPendiente | null }
  | { ok: true; tipo: "SUPERADMIN"; rawToken: string; expiraEn: Date }
  | { ok: false; message: string };

/** `email` must already be normalized by the caller (`shared/validation#email`). */
export async function login(email: string, password: string, ip: string | null, userAgent: string | null): Promise<LoginResult> {
  const inicio = Date.now();
  let result: LoginResult | undefined;
  try {
    result = await intentarLogin(email, password, ip, userAgent);
    return result;
  } finally {
    if (!result?.ok) await esperarHasta(inicio + AUTH_POLICY.loginFallidoMinimoMs);
  }
}

async function esperarHasta(instante: number): Promise<void> {
  const resto = instante - Date.now();
  if (resto > 0) await new Promise((resolve) => setTimeout(resolve, resto));
}

async function intentarLogin(email: string, password: string, ip: string | null, userAgent: string | null): Promise<LoginResult> {
  const candidate = await resolveLoginByEmail(email);
  // Email is unique across usuario and superadmin; the rejection floor above hides the extra round trip.
  const superadmin = candidate ? null : await resolveSuperadminLoginByEmail(email);

  // Always run argon2 verification even for unknown emails (dummy hash fallback) for constant timing.
  const passwordMatches = await verifyPassword(candidate?.passwordHash ?? superadmin?.passwordHash ?? null, password);

  if (superadmin) {
    return loginSuperadmin(superadmin, passwordMatches, ip, userAgent);
  }

  if (!candidate) {
    return { ok: false, message: GENERIC_LOGIN_ERROR };
  }

  const now = new Date();
  const decision = decideLogin({
    found: true,
    estado: candidate.estado,
    bloqueadoHasta: candidate.bloqueadoHasta,
    passwordMatches,
    now,
  });

  return withTenantTransaction(candidate.tenantId, async (tx) => {
    // SUSPENDIDO or dado-de-baja pharmacy gets no session (openspec/specs/plataforma/spec.md P11); read only after a correct password so rejected paths stay uniform.
    if (decision === "OK" && !(await tenantPuedeIniciarSesion(tx, candidate.tenantId))) {
      return { ok: false, message: GENERIC_LOGIN_ERROR };
    }

    if (decision === "OK") {
      await recordLoginSuccess(tx, candidate.usuarioId, now);

      const rawToken = generateOpaqueToken();
      const tokenHash = hashToken(rawToken);
      const expiraEn = computeAbsoluteExpiry(now);
      await insertSesionInTx(tx, { tenantId: candidate.tenantId, usuarioId: candidate.usuarioId, tokenHash, ip, userAgent, expiraEn });

      // Success path only: rejected logins must stay uniform (no extra read or state hint).
      const [pasoPendiente = null] = await loadPasosPendientes(tx, candidate.usuarioId);

      return { ok: true, tipo: "USUARIO", rawToken, expiraEn, pasoPendiente };
    }

    // Only a wrong password on a live account counts toward lockout; counting locked/inactive accounts would extend/obscure the window.
    if (decision === "WRONG_PASSWORD") {
      const intentosFallidos = await recordLoginFailure(tx, candidate.usuarioId, {
        maxIntentos: AUTH_POLICY.maxFailedLoginAttempts,
        bloqueadoHasta: new Date(now.getTime() + AUTH_POLICY.lockoutMinutes * 60 * 1000),
      });
      const lockedOut = intentosFallidos >= AUTH_POLICY.maxFailedLoginAttempts;

      if (lockedOut) {
        // No session exists yet, so the affected usuario is recorded as their own audit actor.
        await auditRecord(tx, {
          tenantId: candidate.tenantId,
          usuarioId: candidate.usuarioId,
          entidad: "usuario",
          entidadId: candidate.usuarioId,
          accion: TipoAccion.LOGIN_FALLIDO_BLOQUEO,
          motivo: `Bloqueo tras ${intentosFallidos} intentos fallidos consecutivos.`,
        });
      }
    }

    return { ok: false, message: GENERIC_LOGIN_ERROR };
  });
}

/** Superadmin branch: same decision table and lockout via platform SQL functions (which audit in `fsj.plataforma_auditoria`). */
async function loginSuperadmin(
  superadmin: SuperadminLoginCandidate,
  passwordMatches: boolean,
  ip: string | null,
  userAgent: string | null,
): Promise<LoginResult> {
  const now = new Date();
  const decision = decideLogin({ found: true, estado: superadmin.estado, bloqueadoHasta: superadmin.bloqueadoHasta, passwordMatches, now });
  const { requestId } = await getRequestContext();
  const meta = { ip, userAgent, requestId };

  if (decision === "OK") {
    const rawToken = generateOpaqueToken();
    try {
      const expiraEn = await withPlatformTransaction((tx) => iniciarSesionPlataforma(tx, superadmin.superadminId, hashToken(rawToken), meta));
      return { ok: true, tipo: "SUPERADMIN", rawToken, expiraEn };
    } catch (error) {
      // INV-PLAT-AUTH: set INACTIVO or locked between the resolver read and this call.
      if (error instanceof InvariantViolationError) return { ok: false, message: GENERIC_LOGIN_ERROR };
      throw error;
    }
  }

  if (decision === "WRONG_PASSWORD") {
    await withPlatformTransaction((tx) =>
      registrarLoginFallidoPlataforma(
        tx,
        superadmin.superadminId,
        { maxIntentos: AUTH_POLICY.maxFailedLoginAttempts, bloqueadoHasta: new Date(now.getTime() + AUTH_POLICY.lockoutMinutes * 60 * 1000) },
        meta,
      ),
    );
  }

  return { ok: false, message: GENERIC_LOGIN_ERROR };
}
