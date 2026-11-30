/**
 * `audit.record(tx, ...)` writes one immutable (append-only) row to
 * `fsj.registro_auditoria` inside the caller's `withTenantTransaction` so
 * audit rolls back with the business write. Only `defineCommand` should
 * construct rows, sourcing `usuarioId`/`tenantId` from the session.
 */
import type { Prisma } from "@/generated/prisma/client";
import { TipoAccion } from "@/generated/prisma/client";
import { solicitudDeOperador } from "@/shared/auth/operador-context";
import { getRequestContext, type RequestContext } from "./request-context";

export { TipoAccion };

/**
 * `valorAnterior`/`valorNuevo`/`contexto` must NEVER contain passwords, PINs,
 * `password_hash`, `token_hash`, secrets, or patient free text; callers must redact.
 */
export interface AuditRecordInput {
  /** From the authenticated session, never client input. */
  tenantId: string;
  /** From the authenticated session, never client input. */
  usuarioId: string;
  entidad: string;
  entidadId: string;
  accion: TipoAccion;
  valorAnterior?: Prisma.InputJsonValue | null;
  valorNuevo?: Prisma.InputJsonValue | null;
  motivo?: string;
  /** Only when a second user authorized the action (e.g. DT). */
  autorizadoPorId?: string;
  /** Extra context (never secrets); merged over automatic request context. */
  contexto?: Prisma.InputJsonValue;
  ip?: string;
}

function esObjetoPlano(value: unknown): value is Record<string, Prisma.InputJsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Writes one immutable audit row inside `tx`, automatically attaching request
 * IP/UA/requestId and cuenta-de-sector terminal context.
 */
export async function record(tx: Prisma.TransactionClient, input: AuditRecordInput): Promise<void> {
  await tx.registroAuditoria.create({ data: datosDeRegistro(input, await getRequestContext(), solicitudDeOperador()?.operador) });
}

/** Keeps `createMany` bind parameters well under Postgres' limit. */
const REGISTROS_POR_LOTE = 500;

/** Batched `record` for bulk operations within one request. */
export async function recordMany(tx: Prisma.TransactionClient, inputs: readonly AuditRecordInput[]): Promise<void> {
  if (inputs.length === 0) return;
  const request = await getRequestContext();
  const operador = solicitudDeOperador()?.operador;
  for (let inicio = 0; inicio < inputs.length; inicio += REGISTROS_POR_LOTE) {
    await tx.registroAuditoria.createMany({ data: inputs.slice(inicio, inicio + REGISTROS_POR_LOTE).map((input) => datosDeRegistro(input, request, operador)) });
  }
}

type OperadorDeSolicitud = NonNullable<ReturnType<typeof solicitudDeOperador>>["operador"];

function datosDeRegistro(input: AuditRecordInput, request: RequestContext, operador: OperadorDeSolicitud | undefined): Prisma.RegistroAuditoriaCreateManyInput {
  const automatico: Record<string, Prisma.InputJsonValue> = {};
  if (request.requestId) automatico.requestId = request.requestId;
  if (request.userAgent) automatico.userAgent = request.userAgent;
  // Include shared terminal and verification method when acting via cuenta de sector (openspec/specs/cuentas-de-sector/spec.md).
  if (operador && operador.usuarioId === input.usuarioId) {
    automatico.terminal = operador.terminal;
    automatico.verificacion = operador.verificacion;
  }
  const contexto: Prisma.InputJsonValue | undefined =
    input.contexto === undefined
      ? Object.keys(automatico).length > 0
        ? automatico
        : undefined
      : esObjetoPlano(input.contexto)
        ? { ...automatico, ...input.contexto }
        : { ...automatico, datos: input.contexto };

  return {
    tenantId: input.tenantId,
    usuarioId: input.usuarioId,
    entidad: input.entidad,
    entidadId: input.entidadId,
    accion: input.accion,
    valorAnterior: input.valorAnterior ?? undefined,
    valorNuevo: input.valorNuevo ?? undefined,
    motivo: input.motivo,
    autorizadoPorId: input.autorizadoPorId,
    contexto,
    ip: input.ip ?? request.ip ?? undefined,
  };
}
