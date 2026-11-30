/**
 * Centralized auth policy constants (pure, safe for domain and client code).
 * Single source of truth for timeouts, lockouts, and credential rules.
 */

export const AUTH_POLICY = {
  sessionIdleMinutes: 30,

  /** Idle timeout for cuenta-de-sector shared sessions (openspec/specs/cuentas-de-sector/spec.md); longer because PIN guards sensitive actions. */
  sessionIdleMinutesSector: 240,

  sessionAbsoluteHours: 12,

  maxFailedLoginAttempts: 5,

  lockoutMinutes: 15,

  /** Minimum duration for every rejected login so unknown and known emails take equal time (non-enumeration); must exceed slowest rejection path. */
  loginFallidoMinimoMs: 1000,

  minPasswordLength: 8,

  /** Minimum length for admin-issued temporary passwords (replaced on first login). */
  minTemporaryPasswordLength: 6,

  reauthWindowMinutes: 15,

  /** Exact PIN length (single source of truth for format checks and UI). */
  pinLength: 4,

  /** Separate from password lockout so PIN brute-forcing cannot lock the account itself (DoS avoidance). */
  maxFailedPinAttempts: 5,
} as const;

export type AuthPolicy = typeof AUTH_POLICY;

/** Technical ceiling on password input length to prevent hashing oversized bodies; shared by `validatePassword` and the hasher. */
export const MAX_PASSWORD_LENGTH = 256;

/**
 * Single source of truth for password rules (server validation and client
 * checklist); must stay free of server-only imports.
 */
export interface PasswordRequirement {
  id: string;
  label: string;
  error: string;
  test: (password: string) => boolean;
  /** Enforced on server and submit gating, omitted from UI checklist. */
  internal?: boolean;
}

export const PASSWORD_REQUIREMENTS: readonly PasswordRequirement[] = [
  {
    id: "min-length",
    label: `Al menos ${AUTH_POLICY.minPasswordLength} caracteres`,
    error: `Debe tener al menos ${AUTH_POLICY.minPasswordLength} caracteres.`,
    test: (password) => password.length >= AUTH_POLICY.minPasswordLength,
  },
  {
    id: "uppercase",
    label: "Al menos una letra mayúscula",
    error: "Debe tener al menos una letra mayúscula.",
    // \p{Lu}: any uppercase letter, including Ñ and accented ones.
    test: (password) => /\p{Lu}/u.test(password),
  },
  {
    id: "max-length",
    label: `Como máximo ${MAX_PASSWORD_LENGTH} caracteres`,
    error: `No puede superar los ${MAX_PASSWORD_LENGTH} caracteres.`,
    test: (password) => password.length <= MAX_PASSWORD_LENGTH,
    internal: true,
  },
  {
    id: "not-blank",
    label: "No puede ser solo espacios",
    error: "No puede estar vacía.",
    test: (password) => password.trim().length > 0,
    internal: true,
  },
];

export function validatePassword(password: string): string[] {
  return PASSWORD_REQUIREMENTS.filter((requirement) => !requirement.test(password)).map((requirement) => requirement.error);
}

/** Temporary password policy (openspec/specs/contrasena-temporal/spec.md): shorter length and no uppercase requirement. */
export const TEMPORARY_PASSWORD_REQUIREMENTS: readonly PasswordRequirement[] = [
  {
    id: "min-length",
    label: `Al menos ${AUTH_POLICY.minTemporaryPasswordLength} caracteres`,
    error: `Debe tener al menos ${AUTH_POLICY.minTemporaryPasswordLength} caracteres.`,
    test: (password) => password.length >= AUTH_POLICY.minTemporaryPasswordLength,
  },
  ...PASSWORD_REQUIREMENTS.filter((requirement) => requirement.internal),
];

export function validateTemporaryPassword(password: string): string[] {
  return TEMPORARY_PASSWORD_REQUIREMENTS.filter((requirement) => !requirement.test(password)).map((requirement) => requirement.error);
}
