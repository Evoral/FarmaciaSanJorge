/**
 * Identifies the acting empleado in a cuenta de sector from their proof alone (openspec/specs/cuentas-de-sector/spec.md).
 * Runs in its own short transaction before the command transaction and returns `{ ok: false }` instead of throwing so rejected attempts commit to audit.
 * Candidate eligibility is enforced via `decideCandidatoOperador`.
 */
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { record as auditRecord, TipoAccion } from "@/shared/audit";
import type { AuthenticatedSession } from "../../domain/session";
import type { Permiso } from "../../domain/permisos";
import { decideCandidatoOperador } from "../../domain/operador-policy";
import { METODO_POR_DEFECTO, METODOS_VERIFICACION } from "../../domain/verificacion/catalogo";
import type { MetodoVerificacion } from "../../domain/verificacion/metodo";
import { loadUsuarioConPermisos } from "../../infrastructure/session-repository";
import { entradaDe } from "./registro";

const credencialOperadorInput = z.object({
  prueba: z.looseObject({ metodo: z.enum(METODOS_VERIFICACION) }),
});

export interface OperadorVerificado {
  id: string;
  email: string;
  nombre: string;
  apellido: string;
  /** The empleado's own effective permisos (the pipeline intersects them with the cuenta de sector's). */
  permisos: ReadonlySet<Permiso>;
}

export type VerificacionDeOperador = { ok: true; operador: OperadorVerificado; metodo: MetodoVerificacion } | { ok: false; message: string };

export const MENSAJE_OPERADOR_RECHAZADO = entradaDe(METODO_POR_DEFECTO).rechazoGenerico;

async function verificarConMetodo<M extends MetodoVerificacion>(
  tx: Prisma.TransactionClient,
  session: AuthenticatedSession,
  metodo: M,
  rawPrueba: unknown,
): Promise<VerificacionDeOperador> {
  const entrada = entradaDe(metodo);
  const parsedPrueba = entrada.prueba.safeParse(rawPrueba);
  if (!parsedPrueba.success) return { ok: false, message: entrada.rechazoGenerico };

  const identificacion = await entrada.identificador.identificar({ tx, tenantId: session.tenantId }, parsedPrueba.data);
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
      metodo,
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
    // Internal detail for auditoria.ver only -- never returned to the terminal and never logs the proof.
    motivo: `Identificación de empleado rechazada (método ${metodo}, motivo interno: ${motivoInterno}).`,
    contexto: { sesionId: session.sesionId },
  });

  return { ok: false, message: identificacion.ok ? entrada.rechazoGenerico : entrada.rechazo[identificacion.motivo] };
}

/** `credencial` is untrusted request input (`conOperador`); `session.tenantId` scopes the lookup. */
export async function verificarOperadorEnTx(tx: Prisma.TransactionClient, session: AuthenticatedSession, credencial: unknown): Promise<VerificacionDeOperador> {
  const parsed = credencialOperadorInput.safeParse(credencial);
  if (!parsed.success) return { ok: false, message: MENSAJE_OPERADOR_RECHAZADO };
  const metodo = parsed.data.prueba.metodo;
  if (!session.sector?.metodosHabilitados.has(metodo)) {
    await auditRecord(tx, {
      tenantId: session.tenantId,
      usuarioId: session.usuario.id,
      entidad: "operador",
      entidadId: session.usuario.id,
      accion: TipoAccion.AUTORIZAR,
      motivo: `Identificación de empleado rechazada (método ${metodo}, motivo interno: METODO_NO_HABILITADO).`,
      contexto: { sesionId: session.sesionId },
    });
    return { ok: false, message: MENSAJE_OPERADOR_RECHAZADO };
  }
  return verificarConMetodo(tx, session, metodo, parsed.data.prueba);
}
