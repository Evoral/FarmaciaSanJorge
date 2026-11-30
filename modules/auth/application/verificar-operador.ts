/**
 * Identifies the acting empleado in a cuenta de sector from their PIN alone (openspec/specs/cuentas-de-sector/spec.md).
 * Runs in its own short transaction before the command transaction and returns `{ ok: false }` instead of throwing so rejected attempts commit to audit.
 * The PIN is an identifier here (no attempt counter/lockout); candidate eligibility is enforced via `decideCandidatoOperador`.
 */
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { record as auditRecord, TipoAccion } from "@/shared/audit";
import type { AuthenticatedSession } from "../domain/session";
import type { Permiso } from "../domain/permisos";
import { decideCandidatoOperador } from "../domain/operador-policy";
import type { IdentificadorDeEmpleado, MetodoVerificacion, RechazoIdentificacion } from "../domain/verificacion-identidad";
import { loadUsuarioConPermisos } from "../infrastructure/session-repository";
import { identificadorPin, type ContextoIdentificacion } from "./identificador-pin";

const IDENTIFICADORES: { [M in MetodoVerificacion]: IdentificadorDeEmpleado<M, ContextoIdentificacion> } = {
  PIN: identificadorPin,
};

const pruebaDeIdentidadInput = z.discriminatedUnion("metodo", [z.object({ metodo: z.literal("PIN"), pin: z.string().min(1).max(64) })]);

const credencialOperadorInput = z.object({ prueba: pruebaDeIdentidadInput });

export interface OperadorVerificado {
  id: string;
  email: string;
  nombre: string;
  apellido: string;
  /** The empleado's own effective permisos (the pipeline intersects them with the cuenta de sector's). */
  permisos: ReadonlySet<Permiso>;
}

export type VerificacionDeOperador = { ok: true; operador: OperadorVerificado; metodo: MetodoVerificacion } | { ok: false; message: string };

export const MENSAJE_OPERADOR_RECHAZADO = "No se pudo identificar al empleado. Volvé a ingresar el PIN.";

const MENSAJES_RECHAZO: Record<RechazoIdentificacion, string> = {
  NO_RECONOCIDA: "El PIN no corresponde a ningún empleado habilitado.",
  AMBIGUA: "Ese PIN lo tiene más de un empleado. Cambialo desde «Mi cuenta» para poder identificarte.",
};

/** `credencial` is untrusted request input (`conOperador`); `session.tenantId` scopes the lookup. */
export async function verificarOperadorEnTx(tx: Prisma.TransactionClient, session: AuthenticatedSession, credencial: unknown): Promise<VerificacionDeOperador> {
  const parsed = credencialOperadorInput.safeParse(credencial);
  if (!parsed.success) return { ok: false, message: MENSAJE_OPERADOR_RECHAZADO };
  const { prueba } = parsed.data;

  const identificacion = await IDENTIFICADORES[prueba.metodo].identificar({ tx, tenantId: session.tenantId }, prueba);
  const candidato = identificacion.ok ? await loadUsuarioConPermisos(tx, identificacion.usuarioId) : null;
  // Re-checked on the loaded row so eligibility has one source of truth.
  const candidatura =
    candidato && candidato.tenantId === session.tenantId
      ? decideCandidatoOperador({
          encontrado: true,
          estado: candidato.estado,
          esSector: candidato.esSector,
          esTecnico: candidato.esTecnico,
          debeCambiarPassword: candidato.debeCambiarPassword,
        })
      : "NO_ENCONTRADO";

  if (candidatura === "OK" && candidato) {
    return {
      ok: true,
      metodo: prueba.metodo,
      operador: { id: candidato.id, email: candidato.email, nombre: candidato.nombre, apellido: candidato.apellido, permisos: candidato.permisos },
    };
  }

  const motivoInterno = identificacion.ok ? candidatura : identificacion.motivo;
  await auditRecord(tx, {
    tenantId: session.tenantId,
    usuarioId: session.usuario.id,
    entidad: "operador",
    entidadId: session.usuario.id,
    accion: TipoAccion.AUTORIZAR,
    // Internal detail for auditoria.ver only -- never returned to the terminal and never logs the PIN.
    motivo: `Identificación de empleado rechazada (método ${prueba.metodo}, motivo interno: ${motivoInterno}).`,
    contexto: { sesionId: session.sesionId },
  });

  return { ok: false, message: identificacion.ok ? MENSAJE_OPERADOR_RECHAZADO : MENSAJES_RECHAZO[identificacion.motivo] };
}
