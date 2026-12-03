import type { PasoPendiente } from "@/shared/auth/pasos";
import type { Permiso } from "./permisos";
import type { MetodoVerificacion } from "./verificacion/metodo";

export interface AuthenticatedUsuario {
  id: string;
  email: string;
  nombre: string;
  apellido: string;
}

/** Set on the session of a cuenta de sector (`usuario.es_sector`, openspec/specs/cuentas-de-sector/spec.md). */
export interface SesionDeSector {
  permisosConPin: ReadonlySet<Permiso>;
  metodosHabilitados: ReadonlySet<MetodoVerificacion>;
}

/** Where a verified empleado is acting from: the cuenta de sector whose session carried the request. */
export interface TerminalDeOrigen {
  usuarioId: string;
  nombre: string;
  sesionId: string;
  verificacion: MetodoVerificacion;
}

/** Authenticated principal for the request: loaded once by `requireSession()` so `authorize`/`can` read `permisos` without re-querying the DB. */
export interface AuthenticatedSession {
  usuario: AuthenticatedUsuario;
  tenantId: string;
  sesionId: string;
  permisos: ReadonlySet<Permiso>;
  /** `sesion.reautenticada_en`, set by `reautenticar()` and checked by `requireRecentReauth`. */
  reautenticadaEn: Date | null;
  sector?: SesionDeSector | null;
  /**
   * Set on command handler sessions when an empleado was verified in the request (`shared/usecase.ts`):
   * `usuario` and `permisos` reflect the empleado (intersected with the sector account).
   */
  terminal?: TerminalDeOrigen | null;
  /** Pending onboarding steps, first element is current (openspec/specs/contrasena-temporal/spec.md); omitted in fixtures means none. */
  pasosPendientes?: readonly PasoPendiente[];
  /** True when all roles are ADMINISTRADOR, so no PIN is required (openspec/specs/contrasena-temporal/spec.md, CT9); omitted in fixtures means false. */
  soloAdministrador?: boolean;
}
