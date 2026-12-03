/**
 * DT co-signature verification for libro anulación/rectificación. Runs in its own transaction and returns
 * `{ ok: false }` instead of throwing on rejection so the failed-attempt counter and failure audit record are
 * not rolled back. No `requireRecentReauth`: the session identifies the requester and the DT's password is the authorization.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { uuid } from "@/shared/validation";
import { verifyPassword } from "@/modules/auth/domain/password";
import { AUTH_POLICY } from "@/shared/auth/policy";
import { record as auditRecord, TipoAccion } from "@/shared/audit";
import { decideCoFirma } from "@/modules/stock/domain/co-firma";
import { registrarFallaPasswordEnTx, registrarExitoPasswordEnTx } from "@/modules/auth/application/en-tx/bloqueo-password";
import { resolveDtCandidato, esDtVigenteHoy } from "../infrastructure/co-firma-repository";

export const CO_FIRMA_LIBRO_GENERIC_ERROR =
  "No se pudo validar la contraseña del Director Técnico. Verificá el usuario y la contraseña, o que la designación esté vigente.";

const verificarCoFirmaDtInput = z.object({
  dtUsuarioId: uuid,
  password: z.string().min(1),
});

export interface VerificarCoFirmaDtLibroInput {
  dtUsuarioId: string;
  password: string;
}

export type CoFirmaLibroResult = { ok: true; dtUsuarioId: string } | { ok: false; message: string };

export const verificarCoFirmaDtLibroCommand = defineCommand<VerificarCoFirmaDtLibroInput, CoFirmaLibroResult>({
  name: "libro.anulacion.verificarCoFirmaDt",
  permiso: "libro.anulacion.solicitar",
  input: verificarCoFirmaDtInput,
  audit: { skip: true, reason: "Audits CONDITIONALLY (failed attempts only) via a manual auditRecord call -- see this file's module doc comment." },
  handler: async ({ tx, session, input }) => {
    const candidate = await resolveDtCandidato(tx, session.tenantId, input.dtUsuarioId);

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
      const output: CoFirmaLibroResult = { ok: true, dtUsuarioId: candidate!.usuarioId };
      return { output };
    }

    if (decision === "PASSWORD_INCORRECTA" && candidate) {
      await registrarFallaPasswordEnTx(tx, candidate.usuarioId, {
        maxIntentos: AUTH_POLICY.maxFailedLoginAttempts,
        bloqueadoHasta: new Date(now.getTime() + AUTH_POLICY.lockoutMinutes * 60 * 1000),
      });
    }

    await auditRecord(tx, {
      tenantId: session.tenantId,
      usuarioId: session.usuario.id,
      entidad: "co_firma_dt",
      entidadId: input.dtUsuarioId,
      accion: TipoAccion.AUTORIZAR,
      motivo: `Co-firma de Director Técnico rechazada para anulación de asiento (motivo interno: ${decision}).`,
    });

    const output: CoFirmaLibroResult = { ok: false, message: CO_FIRMA_LIBRO_GENERIC_ERROR };
    return { output };
  },
});

export async function verificarCoFirmaDtLibro(input: VerificarCoFirmaDtLibroInput): Promise<CoFirmaLibroResult> {
  return verificarCoFirmaDtLibroCommand.execute(input);
}
