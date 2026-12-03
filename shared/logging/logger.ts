/**
 * Structured logging (pino). Patient/prescription data and secrets are never
 * logged; `REDACT_PATHS` is a defense-in-depth net for accidental inclusion.
 */
import pino from "pino";
import { CLAVES_Y_CAMPOS_DE_PRUEBA } from "@/shared/auth/operador-campos";
import { getEnv } from "@/shared/env";

/** Exported so unit tests assert against the real list instead of a drifting copy. */
export const REDACT_PATHS = [
  "password",
  "*.password",
  "*.*.password",
  "token",
  "*.token",
  "*.*.token",
  "cookie",
  "*.cookie",
  "req.headers.cookie",
  "req.headers.authorization",
  "*.authorization",
  "*.*.authorization",
  "DATABASE_URL",
  "*.DATABASE_URL",
  "DIRECT_URL",
  "*.DIRECT_URL",
  // Patient PII: dni/cuil are redacted globally; nombre/apellido/telefono/email only under `paciente.*` so non-patient entities remain loggable.
  "dni",
  "*.dni",
  "*.*.dni",
  "cuil",
  "*.cuil",
  "*.*.cuil",
  "paciente.nombre",
  "*.paciente.nombre",
  "paciente.apellido",
  "*.paciente.apellido",
  "paciente.telefono",
  "*.paciente.telefono",
  "paciente.email",
  "*.paciente.email",
  "paciente.nroCredencial",
  "*.paciente.nroCredencial",
  // PINs, password variants, and receta health/address fields.
  ...enTresNiveles([
    ...CLAVES_Y_CAMPOS_DE_PRUEBA,
    "pinRepeat",
    "pinHash",
    "passwordActual",
    "passwordHash",
    "passwordTemporal",
    "passwordTemporalRepeat",
    "diagnostico",
    "diagnosticoCodigo",
    "diagnosticoDescripcion",
    "domicilio",
    "domicilioPaciente",
    "domicilioEntrega",
    "domicilioEnvio",
  ]),
];

function enTresNiveles(claves: readonly string[]): string[] {
  return claves.flatMap((clave) => [clave, `*.${clave}`, `*.*.${clave}`]);
}

let instance: pino.Logger | undefined;

function createLogger(): pino.Logger {
  // Safe to call getEnv() here because pino is instantiated lazily on first log call.
  const env = getEnv();

  return pino({
    level: env.LOG_LEVEL,
    redact: { paths: REDACT_PATHS, censor: "[REDACTED]" },
    ...(env.NODE_ENV === "development"
      ? { transport: { target: "pino-pretty", options: { colorize: true } } }
      : {}),
  });
}

export function getLogger(): pino.Logger {
  if (!instance) instance = createLogger();
  return instance;
}

export function loggerForRequest(requestId: string): pino.Logger {
  return getLogger().child({ requestId });
}

export function resetLoggerForTests(): void {
  instance = undefined;
}
