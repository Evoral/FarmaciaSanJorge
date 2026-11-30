/**
 * Application error hierarchy and safe error mapping.
 *
 * DB invariants raise `INV-XXX: ...` with SQLSTATE P0001; `mapDbError` turns
 * them into `InvariantViolationError` and wraps everything else safely so raw
 * SQL, stack traces, or driver errors never leak outside the server.
 */
import { getLogger } from "@/shared/logging/logger";
import type { PasoPendiente } from "@/shared/auth/pasos";
import { MENSAJE_INVARIANTE_GENERICO, mensajeParaInvariante } from "./mensajes-invariantes";

export { MENSAJES_INVARIANTES, MENSAJE_INVARIANTE_GENERICO, mensajeParaInvariante, mensajeGlobalParaInvariante } from "./mensajes-invariantes";

export type AppErrorCode =
  | "DOMAIN_ERROR"
  | "AUTHENTICATION_ERROR"
  | "AUTHORIZATION_ERROR"
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "CONFLICT"
  | "INVARIANT_VIOLATION"
  | "STEP_UP_REQUIRED"
  | "PASOS_PENDIENTES"
  | "INTERNAL_ERROR";

export interface AppErrorOptions {
  cause?: unknown;
  /** Top-level input keys (`name` of the submitted control) so the UI can mark offending fields (`shared/ui/field-errors.ts`). */
  fields?: readonly string[];
}

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly fields?: readonly string[];

  constructor(code: AppErrorCode, message: string, options?: AppErrorOptions) {
    super(message, options && "cause" in options ? { cause: options.cause } : undefined);
    this.code = code;
    this.name = new.target.name;
    if (options?.fields && options.fields.length > 0) {
      this.fields = options.fields;
    }
  }
}

export class DomainError extends AppError {
  constructor(message: string, options?: AppErrorOptions) {
    super("DOMAIN_ERROR", message, options);
  }
}

/** Missing/expired/revoked session (401-shaped), distinct from `AuthorizationError` (403-shaped). */
export class AuthenticationError extends AppError {
  constructor(message = "Tu sesión no es válida o expiró. Iniciá sesión nuevamente.", options?: { cause?: unknown }) {
    super("AUTHENTICATION_ERROR", message, options);
  }
}

export class AuthorizationError extends AppError {
  constructor(message = "No tenés permiso para realizar esta acción.", options?: { cause?: unknown }) {
    super("AUTHORIZATION_ERROR", message, options);
  }
}

/** Authenticated and authorized, but requires recent re-authentication (step-up). */
export class StepUpRequiredError extends AppError {
  constructor(message = "Esta acción requiere que vuelvas a confirmar tu identidad.", options?: { cause?: unknown }) {
    super("STEP_UP_REQUIRED", message, options);
  }
}

/**
 * Shared-session action requires the acting empleado's PIN (openspec/specs/cuentas-de-sector/spec.md).
 * Shares `STEP_UP_REQUIRED` code, but deliberately NOT a `StepUpRequiredError` subclass.
 */
export class OperadorRequeridoError extends AppError {
  constructor(message = "Esta acción requiere que el empleado que la realiza se identifique con su PIN.", options?: { cause?: unknown }) {
    super("STEP_UP_REQUIRED", message, options);
  }
}

/** Session must complete a pending step before using the app (openspec/specs/contrasena-temporal/spec.md). */
export class PasosPendientesError extends AppError {
  readonly paso: PasoPendiente;

  constructor(paso: PasoPendiente, options?: { cause?: unknown }) {
    super(
      "PASOS_PENDIENTES",
      paso === "cambiar-password"
        ? "Antes de seguir tenés que cambiar tu contraseña temporal."
        : "Antes de seguir tenés que configurar tu PIN.",
      options,
    );
    this.paso = paso;
  }
}

export class NotFoundError extends AppError {
  constructor(message = "No se encontró el registro solicitado.", options?: { cause?: unknown }) {
    super("NOT_FOUND", message, options);
  }
}

export class ValidationError extends AppError {
  constructor(message: string, options?: AppErrorOptions) {
    super("VALIDATION_ERROR", message, options);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("CONFLICT", message, options);
  }
}

export class InvariantViolationError extends AppError {
  readonly invariantCode: string;

  constructor(invariantCode: string, message: string, options?: { cause?: unknown }) {
    super("INVARIANT_VIOLATION", message, options);
    this.invariantCode = invariantCode;
  }
}

interface PrismaLikeKnownError {
  code: string;
  message: string;
  meta?: Record<string, unknown>;
}

function isPrismaLikeKnownError(e: unknown): e is PrismaLikeKnownError {
  return (
    typeof e === "object" &&
    e !== null &&
    "code" in e &&
    typeof (e as { code: unknown }).code === "string" &&
    "message" in e
  );
}

const INV_CODE_PATTERN = /INV-([A-Z0-9]+(?:-[A-Z0-9]+)*)/;

function extractInvariantCode(message: string): string | null {
  const match = INV_CODE_PATTERN.exec(message);
  return match ? `INV-${match[1]}` : null;
}

/** Maps a thrown DB/driver error to an `AppError` subclass; unknown errors become `INTERNAL_ERROR`. */
export function mapDbError(e: unknown): AppError {
  if (e instanceof AppError) return e;

  if (isPrismaLikeKnownError(e)) {
    // Postgres RAISE EXCEPTION (P0001) surfaces under P2010 or similar; match INV-XXX regardless of Prisma code.
    const invCode = extractInvariantCode(e.message);
    if (invCode) {
      return new InvariantViolationError(invCode, e.message, { cause: e });
    }

    if (e.code === "P2002") {
      return new ConflictError("Ya existe un registro con esos mismos datos.", { cause: e });
    }
    if (e.code === "P2003") {
      return new ConflictError("La operación hace referencia a un registro que no existe o no está disponible.", {
        cause: e,
      });
    }
    if (e.code === "P2025") {
      return new NotFoundError(undefined, { cause: e });
    }

    // Postgres EXCLUDE constraint (23P01, currently only designacion_dt_titular_no_solapa): Prisma pg adapter wraps it as generic P2039 with 23P01 in meta/message.
    if (
      e.code === "P2039" &&
      (e.message.includes("23P01") ||
        (e.meta as { driverAdapterError?: { cause?: { code?: string } } } | undefined)?.driverAdapterError?.cause?.code === "23P01")
    ) {
      return new ConflictError("Ya existe una designación TITULAR vigente que se superpone con ese período.", { cause: e });
    }

    // Deadlock (40P01) / serialization failure (40001) / Prisma P2034: map to a retryable ConflictError.
    if (e.code === "40P01" || e.code === "40001" || e.code === "P2034") {
      return new ConflictError("La operación no se pudo completar por una actualización concurrente. Volvé a intentarlo.", {
        cause: e,
      });
    }

    return new AppError("INTERNAL_ERROR", "Ocurrió un error en la base de datos.", { cause: e });
  }

  if (e instanceof Error) {
    const invCode = extractInvariantCode(e.message);
    if (invCode) {
      return new InvariantViolationError(invCode, e.message, { cause: e });
    }
    return new AppError("INTERNAL_ERROR", "Ocurrió un error inesperado.", { cause: e });
  }

  return new AppError("INTERNAL_ERROR", "Ocurrió un error inesperado.", { cause: e });
}

/**
 * Returns the end-user Spanish message for `error`, never exposing raw DB text
 * or `INV-XXX` codes; `AuthenticationError`/`AuthorizationError` use fixed
 * messages so internal detail (e.g. missing permiso) never leaks.
 */
export function userMessageFor(error: unknown, fallback: string): string {
  if (!(error instanceof AppError)) return fallback;
  if (error instanceof InvariantViolationError) return mensajeParaInvariante(error.invariantCode);

  switch (error.code) {
    case "AUTHENTICATION_ERROR":
      return MENSAJES_SEGUROS.AUTHENTICATION_ERROR;
    case "AUTHORIZATION_ERROR":
      return MENSAJES_SEGUROS.AUTHORIZATION_ERROR;
    case "INTERNAL_ERROR":
      return fallback;
    case "INVARIANT_VIOLATION":
      // A bare `AppError("INVARIANT_VIOLATION", ...)` without the subclass.
      return mensajeParaInvariante(extractInvariantCode(error.message) ?? "");
    default: {
      const embedded = extractInvariantCode(error.message);
      return embedded ? mensajeParaInvariante(embedded) : error.message;
    }
  }
}

/**
 * Logs unexpected, invariant, authorization, and cause-wrapped errors server-side
 * with their raw message before UI translation; best-effort (never throws).
 */
export function logErrorForDiagnostics(error: unknown, context?: Record<string, unknown>): void {
  const level = diagnosticLevel(error);
  if (!level) return;
  try {
    const details =
      error instanceof AppError
        ? { code: error.code, ...(error instanceof InvariantViolationError ? { invariantCode: error.invariantCode } : {}) }
        : {};
    getLogger()[level]({ err: error, ...details, ...context }, "Error replaced by a user-facing message");
  } catch {
    // Logger unavailable (e.g. env not configured in tests): never mask the original error.
  }
}

function diagnosticLevel(error: unknown): "error" | "warn" | null {
  if (!(error instanceof AppError) || error.code === "INTERNAL_ERROR") return "error";
  if (error instanceof InvariantViolationError || error.code === "AUTHORIZATION_ERROR") return "warn";
  if (error.cause !== undefined) return "warn";
  return null;
}

export interface SafeError {
  code: AppErrorCode | string;
  message: string;
  requestId: string;
}

const MENSAJES_SEGUROS: Record<AppErrorCode, string> = {
  DOMAIN_ERROR: "No se pudo completar la operación.",
  AUTHENTICATION_ERROR: "Tu sesión no es válida o expiró. Iniciá sesión nuevamente.",
  AUTHORIZATION_ERROR: "No tenés permiso para realizar esta acción.",
  NOT_FOUND: "No se encontró el registro solicitado.",
  VALIDATION_ERROR: "Los datos ingresados no son válidos.",
  CONFLICT: "La operación entra en conflicto con el estado actual de los datos. Actualizá la página y volvé a intentarlo.",
  INVARIANT_VIOLATION: MENSAJE_INVARIANTE_GENERICO,
  STEP_UP_REQUIRED: "Esta acción requiere que vuelvas a confirmar tu identidad.",
  PASOS_PENDIENTES: "Antes de seguir tenés que completar un paso pendiente en tu cuenta.",
  INTERNAL_ERROR: "Ocurrió un error inesperado. Volvé a intentarlo.",
};

/** Converts any error into a client-safe `SafeError` for route handlers and logs diagnostics server-side. */
export function toSafeError(e: unknown, requestId: string): SafeError {
  const appError = e instanceof AppError ? e : mapDbError(e);
  logErrorForDiagnostics(appError, { requestId });

  if (appError instanceof InvariantViolationError) {
    return { code: appError.code, message: mensajeParaInvariante(appError.invariantCode), requestId };
  }

  // DomainError and ValidationError messages are authored for end users; strip any embedded INV code via userMessageFor.
  if (appError instanceof DomainError || appError instanceof ValidationError) {
    return { code: appError.code, message: userMessageFor(appError, MENSAJES_SEGUROS[appError.code]), requestId };
  }

  return {
    code: appError.code,
    message: MENSAJES_SEGUROS[appError.code],
    requestId,
  };
}
