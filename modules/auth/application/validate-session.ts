/** Validates a raw cookie token and returns `AuthenticatedSession` or `null` (collapsing all failure reasons so clients never learn why). */
import { hashToken } from "../domain/token";
import { derivarPasosPendientes } from "../domain/pasos-pendientes";
import { checkSessionLifecycle } from "../domain/session-policy";
import type { AuthenticatedSession } from "../domain/session";
import {
  resolveSessionTenant,
  findSesionCompletaByTokenHash,
  loadMetodosHabilitados,
  loadPermisosConPin,
  touchSesion,
} from "../infrastructure/session-repository";
import { withTenantTransaction } from "@/shared/db/transaction";

const TOUCH_MIN_INTERVAL_MS = 60_000;

export async function validateSession(rawToken: string, now: Date = new Date()): Promise<AuthenticatedSession | null> {
  const tokenHash = hashToken(rawToken);

  const tenantId = await resolveSessionTenant(tokenHash);
  if (!tenantId) return null;

  return withTenantTransaction(tenantId, async (tx) => {
    const completa = await findSesionCompletaByTokenHash(tx, tokenHash);
    if (!completa) return null;
    const { sesion, usuario, tenantFechaBaja, tenantEstado } = completa;

    if (checkSessionLifecycle(sesion, now, usuario.esSector) !== null) return null;
    if (usuario.estado !== "ACTIVO") return null;
    if (tenantFechaBaja !== null) return null;
    if (tenantEstado !== "ACTIVO") return null;

    // Idle-refresh is a write on every request; skip when recent (1 min granularity is invisible vs >= 30 min idle timeout).
    if (now.getTime() - sesion.ultimoUsoEn.getTime() > TOUCH_MIN_INTERVAL_MS) {
      await touchSesion(tx, sesion.id, now);
    }

    return {
      usuario: { id: usuario.id, email: usuario.email, nombre: usuario.nombre, apellido: usuario.apellido },
      tenantId,
      sesionId: sesion.id,
      permisos: usuario.permisos,
      reautenticadaEn: sesion.reautenticadaEn,
      // openspec/specs/cuentas-de-sector/spec.md
      sector: usuario.esSector
        ? {
            permisosConPin: await loadPermisosConPin(tx, tenantId),
            metodosHabilitados: await loadMetodosHabilitados(tx, tenantId),
          }
        : null,
      pasosPendientes: derivarPasosPendientes({
        debeCambiarPassword: usuario.debeCambiarPassword,
        tienePin: usuario.tienePin,
        esSector: usuario.esSector,
        esTecnico: usuario.esTecnico,
        soloAdministrador: usuario.soloAdministrador,
      }),
      soloAdministrador: usuario.soloAdministrador,
    };
  });
}
