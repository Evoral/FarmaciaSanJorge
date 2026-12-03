/**
 * Use-case pipeline: `requireSession -> authorize -> zod.parse -> [prepare,
 * queries only] -> withTenantTransaction -> audit -> mapDbError`.
 * `defineCommand`/`defineQuery` are the only way to build a use case so the
 * pipeline order is structurally guaranteed.
 *
 * `defineCommand` writes require `audit` data (or an explicit `{ skip: true,
 * reason }`) in the same transaction. `defineQuery` reads still open a
 * `withTenantTransaction` because `set_config('app.tenant_id', ..., true)` is
 * transaction-local (shared/db/transaction.ts), and `prepare` runs outside the
 * tx so network I/O never holds a pooled connection.
 *
 * `authorize()` rejections are best-effort audited (`ACCESO_DENEGADO`). Commands
 * in a cuenta de sector (openspec/specs/cuentas-de-sector/spec.md) attribute
 * PIN-protected actions to the identified empleado via `resolverActor`. All
 * entries register in `listRegisteredUseCases` for auth/label tests.
 */
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { TipoAccion } from "@/generated/prisma/client";
import { requireSession, requireRecentReauth } from "@/shared/auth/session";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { authorize } from "@/shared/auth/authorize";
import type { Permiso } from "@/shared/auth/authorize";
import { verificarOperadorEnTx } from "@/shared/auth/operador";
import type { VerificacionDeOperador } from "@/shared/auth/operador";
import { solicitudDeOperador, type SolicitudDeOperador } from "@/shared/auth/operador-context";
import { camposDeOperador } from "@/shared/auth/operador-campos";
import { withTenantTransaction } from "@/shared/db/transaction";
import { AuthorizationError, DomainError, OperadorRequeridoError, ValidationError, mapDbError } from "@/shared/errors";
import { record as auditRecord } from "@/shared/audit";
import { getLogger } from "@/shared/logging/logger";
import { formatIssuePath } from "@/shared/labels/field-labels";

// zod's built-in messages surface to the UI through parseInput, so they must be Spanish.
z.config(z.locales.es());

export { TipoAccion };

/** Audit data returned by the handler; `entidadId` is required because only the post-write handler knows it. */
export interface AuditWrite {
  entidadId: string;
  valorAnterior?: Prisma.InputJsonValue | null;
  valorNuevo?: Prisma.InputJsonValue | null;
  motivo?: string;
  autorizadoPorId?: string;
  contexto?: Prisma.InputJsonValue;
  ip?: string;
}

/** Requires either an audit target or an explicit `{ skip: true, reason }` opt-out so forgetting audit fails at compile time. */
export type AuditDeclaration = { entidad: string; accion: TipoAccion } | { skip: true; reason: string };

export interface CommandHandlerArgs<TInput> {
  tx: Prisma.TransactionClient;
  session: AuthenticatedSession;
  input: TInput;
}

export interface CommandHandlerResult<TOutput> {
  output: TOutput;
  /** Required unless `audit` is `{ skip: true, ... }` (checked at runtime in `defineCommand`). */
  audit?: AuditWrite;
}

export interface DefineCommandConfig<TInput, TOutput> {
  name: string;
  permiso: Permiso;
  input: z.ZodType<TInput>;
  audit: AuditDeclaration;
  /** Requires recent re-authentication before opening a tx; throws `StepUpRequiredError`. */
  requireRecentReauth?: { maxAgeMinutes: number };
  /** Only flows that resolve pending steps set this; all others are blocked while steps are pending (openspec/specs/contrasena-temporal/spec.md). */
  permitirPasosPendientes?: true;
  handler: (args: CommandHandlerArgs<TInput>) => Promise<CommandHandlerResult<TOutput>>;
}

export interface QueryPrepareArgs<TInput> {
  session: AuthenticatedSession;
  input: TInput;
}

export interface QueryHandlerArgs<TInput, TPrepared = undefined> {
  tx: Prisma.TransactionClient;
  session: AuthenticatedSession;
  input: TInput;
  prepared: TPrepared;
}

export interface DefineQueryConfig<TInput, TOutput, TPrepared = undefined> {
  name: string;
  permiso: Permiso;
  input: z.ZodType<TInput>;
  /**
   * Runs after `authorize()` and `zod.parse`, outside any transaction, so network
   * I/O never holds a pooled connection. Declare before `handler` so TS infers `TPrepared`.
   */
  prepare?: (args: QueryPrepareArgs<TInput>) => Promise<TPrepared>;
  permitirPasosPendientes?: true;
  handler: (args: QueryHandlerArgs<TInput, TPrepared>) => Promise<TOutput>;
}

/** Test-only (and trusted internal callers): skips the cookie/DB session round trip. */
export interface ExecuteOptions {
  session?: AuthenticatedSession;
}

export interface DefinedUseCase<TOutput> {
  readonly name: string;
  readonly permiso: Permiso;
  execute(rawInput: unknown, options?: ExecuteOptions): Promise<TOutput>;
}

export interface RegisteredUseCase {
  kind: "command" | "query";
  name: string;
  permiso: Permiso;
}

/** Includes callable `execute` and zod `input` so tests can verify every use case enforces `authorize` and has field labels. */
interface InternalRegistryEntry extends RegisteredUseCase {
  execute: (rawInput: unknown, options?: ExecuteOptions) => Promise<unknown>;
  input: z.ZodType;
  permitirPasosPendientes: boolean;
}

let registry: InternalRegistryEntry[] = [];

export function listRegisteredUseCases(): readonly RegisteredUseCase[] {
  return registry.map(({ kind, name, permiso }) => ({ kind, name, permiso }));
}

/** Test-only: exposes callable `execute` so tests verify every registered use case enforces `authorize()`. */
export function listRegisteredUseCasesForTests(): readonly InternalRegistryEntry[] {
  return registry;
}

export function resetUsecaseRegistryForTests(): void {
  registry = [];
}

/**
 * Formats Zod issues with human field labels (shared/labels/field-labels.ts) for UI
 * display and attaches top-level field names for form error marking (shared/ui/field-errors.ts).
 */
export function parseInput<TInput>(schema: z.ZodType<TInput>, rawInput: unknown): TInput {
  const result = schema.safeParse(rawInput);
  if (!result.success) {
    const issues = result.error.issues.map((issue) => {
      const label = formatIssuePath(issue.path);
      return label ? `${label}: ${issue.message}` : issue.message;
    });
    const fields = [...new Set(result.error.issues.filter((issue) => issue.path.length > 0).map((issue) => String(issue.path[0])))];
    throw new ValidationError(`Datos inválidos: ${issues.join("; ")}`, { fields });
  }
  return result.data;
}

/**
 * SECURITY: injected sessions are honored only under NODE_ENV=test so production
 * always reads from the session cookie; gates pending steps unless opted out.
 */
async function resolveSession(options: ExecuteOptions | undefined, permitirPasosPendientes: boolean): Promise<AuthenticatedSession> {
  if (options?.session) {
    if (process.env.NODE_ENV !== "test") {
      throw new Error("defineCommand/defineQuery: injecting a session is only allowed under NODE_ENV=test");
    }
    return options.session;
  }
  return permitirPasosPendientes ? requireSession({ permitirPasosPendientes: true }) : requireSession();
}

/**
 * Audits access denials in a separate best-effort tx so rejections are logged even
 * though the operation never starts; never masks the original AuthorizationError.
 */
async function authorizeAuditado(session: AuthenticatedSession, casoDeUso: string, permiso: Permiso): Promise<void> {
  try {
    authorize(session, permiso);
  } catch (error) {
    if (error instanceof AuthorizationError) {
      try {
        await withTenantTransaction(session.tenantId, (tx) =>
          auditRecord(tx, {
            tenantId: session.tenantId,
            usuarioId: session.usuario.id,
            entidad: "acceso",
            entidadId: session.usuario.id,
            accion: TipoAccion.ACCESO_DENEGADO,
            valorNuevo: { casoDeUso, permiso },
          }),
        );
      } catch (auditError) {
        try {
          getLogger().warn({ error: auditError, casoDeUso, permiso }, "Could not audit a denied access attempt");
        } catch {
          // Logging unavailable: still surface the original denial below.
        }
      }
    }
    throw error;
  }
}

/** Memoizes operador verification per request; rejections throw on the PIN field. */
async function operadorVerificado(session: AuthenticatedSession, solicitud: SolicitudDeOperador): Promise<Extract<VerificacionDeOperador, { ok: true }>> {
  const { credencial } = solicitud;
  solicitud.verificacion ??= withTenantTransaction(session.tenantId, (tx) => verificarOperadorEnTx(tx, session, credencial));
  const verificacion = (await solicitud.verificacion) as VerificacionDeOperador;
  if (!verificacion.ok) throw new DomainError(verificacion.message, { fields: camposDeOperador(credencial?.prueba.metodo) });
  return verificacion;
}

/**
 * Attributes commands in a cuenta de sector (openspec/specs/cuentas-de-sector/spec.md)
 * to the PIN-verified empleado, verifying their own permiso in a separate tx and
 * intersecting permissions with the sector.
 */
async function resolverActor(session: AuthenticatedSession, casoDeUso: string, permiso: Permiso): Promise<AuthenticatedSession> {
  const solicitud = solicitudDeOperador();
  if (!session.sector?.permisosConPin.has(permiso)) {
    // A PIN the request carries is checked anyway, before this command runs: an action that chains a command without
    // PIN and one with PIN (saving a receta, then generating its fichas) must not commit the first on a wrong PIN.
    if (session.sector && solicitud?.credencial) await operadorVerificado(session, solicitud);
    return session;
  }

  if (!solicitud?.credencial) {
    if (solicitud) solicitud.requerido = true;
    throw new OperadorRequeridoError();
  }

  const { operador, metodo } = await operadorVerificado(session, solicitud);
  const terminal = { usuarioId: session.usuario.id, nombre: `${session.usuario.nombre} ${session.usuario.apellido}`.trim(), sesionId: session.sesionId, verificacion: metodo };
  solicitud.operador = { usuarioId: operador.id, terminal: { usuarioId: terminal.usuarioId, usuario: terminal.nombre, sesionId: terminal.sesionId }, verificacion: metodo };

  const actor: AuthenticatedSession = {
    ...session,
    usuario: { id: operador.id, email: operador.email, nombre: operador.nombre, apellido: operador.apellido },
    permisos: new Set([...session.permisos].filter((codigo) => operador.permisos.has(codigo))),
    terminal,
  };
  await authorizeAuditado(actor, casoDeUso, permiso);
  return actor;
}

/** Fails at module load if an audit opt-out lacks a substantive reason. */
function assertAuditDeclaration(name: string, audit: AuditDeclaration): void {
  if ("skip" in audit && audit.reason.trim().length < 10) {
    throw new Error(
      `defineCommand("${name}"): audit {skip: true} needs a substantive reason (>= 10 chars) explaining why this write leaves no audit trail (INV-A01).`,
    );
  }
}

export function defineCommand<TInput, TOutput>(config: DefineCommandConfig<TInput, TOutput>): DefinedUseCase<TOutput> {
  assertAuditDeclaration(config.name, config.audit);
  async function execute(rawInput: unknown, options?: ExecuteOptions): Promise<TOutput> {
    const sesionOriginal = await resolveSession(options, config.permitirPasosPendientes === true);
    await authorizeAuditado(sesionOriginal, config.name, config.permiso);
    const session = await resolverActor(sesionOriginal, config.name, config.permiso);
    // An empleado who just proved their identity for this act satisfies step-up by construction.
    if (config.requireRecentReauth && !session.terminal) {
      requireRecentReauth(session, config.requireRecentReauth.maxAgeMinutes);
    }
    const input = parseInput(config.input, rawInput);

    return withTenantTransaction(session.tenantId, async (tx) => {
      const result = await config.handler({ tx, session, input });

      if (!("skip" in config.audit)) {
        if (!result.audit) {
          throw new Error(
            `defineCommand("${config.name}"): declares audit {entidad: "${config.audit.entidad}", accion: "${config.audit.accion}"} ` +
              `but the handler did not return audit data. Return { output, audit } from the handler, or declare ` +
              `audit: { skip: true, reason: "..." } on the command.`,
          );
        }
        await auditRecord(tx, {
          tenantId: session.tenantId,
          usuarioId: session.usuario.id,
          entidad: config.audit.entidad,
          entidadId: result.audit.entidadId,
          accion: config.audit.accion,
          valorAnterior: result.audit.valorAnterior,
          valorNuevo: result.audit.valorNuevo,
          motivo: result.audit.motivo,
          autorizadoPorId: result.audit.autorizadoPorId,
          contexto: result.audit.contexto,
          ip: result.audit.ip,
        });
      }

      return result.output;
    });
  }

  registry.push({
    kind: "command",
    name: config.name,
    permiso: config.permiso,
    execute: execute as InternalRegistryEntry["execute"],
    input: config.input,
    permitirPasosPendientes: config.permitirPasosPendientes === true,
  });

  return { name: config.name, permiso: config.permiso, execute };
}

/** Runs `prepare` and maps thrown errors via `mapDbError` so non-AppError failures become `INTERNAL_ERROR`. */
async function runPrepare<TInput, TPrepared>(
  prepare: (args: QueryPrepareArgs<TInput>) => Promise<TPrepared>,
  args: QueryPrepareArgs<TInput>,
): Promise<TPrepared> {
  try {
    return await prepare(args);
  } catch (e) {
    throw mapDbError(e);
  }
}

/** Read-only use case; still opens a tenant tx to set `app.tenant_id` for RLS. */
export function defineQuery<TInput, TOutput, TPrepared = undefined>(
  config: DefineQueryConfig<TInput, TOutput, TPrepared>,
): DefinedUseCase<TOutput> {
  async function execute(rawInput: unknown, options?: ExecuteOptions): Promise<TOutput> {
    const session = await resolveSession(options, config.permitirPasosPendientes === true);
    await authorizeAuditado(session, config.name, config.permiso);
    const input = parseInput(config.input, rawInput);
    const prepared = config.prepare ? await runPrepare(config.prepare, { session, input }) : (undefined as TPrepared);

    return withTenantTransaction(session.tenantId, (tx) => config.handler({ tx, session, input, prepared }));
  }

  registry.push({
    kind: "query",
    name: config.name,
    permiso: config.permiso,
    execute: execute as InternalRegistryEntry["execute"],
    input: config.input,
    permitirPasosPendientes: config.permitirPasosPendientes === true,
  });

  return { name: config.name, permiso: config.permiso, execute };
}
