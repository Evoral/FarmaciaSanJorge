/**
 * Authenticates a DT (different from the session user) and returns `{ ok: false }`
 * instead of throwing on rejection so `intentos_fallidos` and the failure audit
 * commit rather than rolling back. Reuses login's lockout counters and collapses
 * all rejections to `CO_FIRMA_GENERIC_ERROR` to prevent enumeration.
 */
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { defineCommand } from "@/shared/usecase";
import { uuid } from "@/shared/validation";
import { verifyPassword } from "@/modules/auth/domain/password";
import { AUTH_POLICY } from "@/shared/auth/policy";
import { record as auditRecord, TipoAccion } from "@/shared/audit";
import { decideCoFirma } from "../domain/co-firma";
import { registrarFallaPasswordEnTx, registrarExitoPasswordEnTx } from "@/modules/auth/application/en-tx/bloqueo-password";
import { resolveDtCandidato, esDtVigenteHoy } from "../infrastructure/co-firma-repository";

export const CO_FIRMA_GENERIC_ERROR = "No se pudo validar la contraseña del Director Técnico. Verificá el usuario y la contraseña, o que la designación esté vigente.";

const verificarCoFirmaDtInput = z.object({
  dtUsuarioId: uuid,
  password: z.string().min(1),
});

export interface VerificarCoFirmaDtInput {
  dtUsuarioId: string;
  password: string;
}

export type CoFirmaResult = { ok: true; dtUsuarioId: string } | { ok: false; message: string };

export const verificarCoFirmaDtCommand = defineCommand<VerificarCoFirmaDtInput, CoFirmaResult>({
  name: "stock.ajuste.verificarCoFirmaDt",
  permiso: "stock.ajuste.registrar",
  input: verificarCoFirmaDtInput,
  audit: { skip: true, reason: "Audits CONDITIONALLY (failed attempts only) via a manual auditRecord call -- see this file's module doc comment." },
  handler: async ({ tx, session, input }) => ({ output: await verificarCoFirmaDtEnTx(tx, session, input) }),
});

export async function verificarCoFirmaDtEnTx(
  tx: Prisma.TransactionClient,
  session: AuthenticatedSession,
  input: VerificarCoFirmaDtInput,
): Promise<CoFirmaResult> {
  const candidate = await resolveDtCandidato(tx, session.tenantId, input.dtUsuarioId);

  // Always run verifyPassword (even on null hash) so unknown DT and wrong password stay timing-indistinguishable.
  const passwordMatches = await verifyPassword(candidate?.passwordHash ?? null, input.password);
  const esDtVigente = candidate !== null ? await esDtVigenteHoy(tx, session.tenantId, input.dtUsuarioId) : false;

  const now = new Date();
  const decision = decideCoFirma({
    found: candidate !== null,
    estado: candidate?.estado ?? null,
    bloqueadoHasta: candidate?.bloqueadoHasta ?? null,
    debeCambiarPassword: candidate?.debeCambiarPassword ?? false,
    passwordMatches,
    esDtVigente,
    now,
  });

  if (decision === "OK") {
    await registrarExitoPasswordEnTx(tx, candidate!.usuarioId);
    return { ok: true, dtUsuarioId: candidate!.usuarioId };
  }

  // Only a wrong password for a live DT counts toward lockout (same as login).
  if (decision === "PASSWORD_INCORRECTA" && candidate) {
    await registrarFallaPasswordEnTx(tx, candidate.usuarioId, {
      maxIntentos: AUTH_POLICY.maxFailedLoginAttempts,
      bloqueadoHasta: new Date(now.getTime() + AUTH_POLICY.lockoutMinutes * 60 * 1000),
    });
  }

  // Audit every failed attempt under the operator's session; `motivo` is internal only.
  await auditRecord(tx, {
    tenantId: session.tenantId,
    usuarioId: session.usuario.id,
    entidad: "co_firma_dt",
    entidadId: input.dtUsuarioId,
    accion: TipoAccion.AUTORIZAR,
    motivo: `Co-firma de Director Técnico rechazada (motivo interno: ${decision}).`,
  });

  return { ok: false, message: CO_FIRMA_GENERIC_ERROR };
}

export async function verificarCoFirmaDt(input: VerificarCoFirmaDtInput): Promise<CoFirmaResult> {
  return verificarCoFirmaDtCommand.execute(input);
}
