/**
 * Pure decision rules for INV-USR-004 (>= 1 ACTIVO ADMINISTRADOR per tenant) and
 * INV-USR-005 (an ADMINISTRADOR cannot act on their own account for these operations).
 * Row-locking happens in `modules/usuarios/infrastructure/admin-guard.ts`.
 */

export function esAccionSobreSiMismo(actorUsuarioId: string, usuarioObjetivoId: string): boolean {
  return actorUsuarioId === usuarioObjetivoId;
}

/** `idsAdministradoresActivos` must be the row-locked (`FOR UPDATE`) snapshot for the current tenant. */
export function quedariaSinAdministradores(
  idsAdministradoresActivos: readonly string[],
  usuarioObjetivoId: string,
): boolean {
  return idsAdministradoresActivos.includes(usuarioObjetivoId) && idsAdministradoresActivos.length <= 1;
}
