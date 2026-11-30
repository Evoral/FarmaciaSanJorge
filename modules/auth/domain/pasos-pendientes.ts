/** Pending onboarding steps before using the app (openspec/specs/contrasena-temporal/spec.md). */
import type { PasoPendiente } from "@/shared/auth/pasos";

export interface FactoresDePasosPendientes {
  debeCambiarPassword: boolean;
  tienePin: boolean;
  /** A cuenta de sector identifies its empleados per act, so it has no PIN of its own. */
  esSector: boolean;
  /** The SISTEMA technical user never logs in interactively. */
  esTecnico: boolean;
  /** Admin-only usuarios perform no operative acts, so they have no PIN. */
  soloAdministrador: boolean;
}

/** True when the usuario has at least one role and every role is ADMINISTRADOR (admin + another role still needs a PIN). */
export function esSoloAdministrador(roles: readonly { esAdministrador: boolean }[]): boolean {
  return roles.length > 0 && roles.every((rol) => rol.esAdministrador);
}

/**
 * Returns at most one current step (PIN is asked only after password change).
 * A cuenta de sector has no steps, even if an older row still has `debeCambiarPassword`.
 */
export function derivarPasosPendientes(f: FactoresDePasosPendientes): readonly PasoPendiente[] {
  if (f.esSector) return [];
  if (f.debeCambiarPassword) return ["cambiar-password"];
  if (!f.tienePin && !f.esTecnico && !f.soloAdministrador) return ["configurar-pin"];
  return [];
}
