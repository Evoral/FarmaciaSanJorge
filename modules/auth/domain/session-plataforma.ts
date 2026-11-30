/**
 * Validated platform (superadmin) session (openspec/specs/plataforma/spec.md P4/P6).
 * Has no tenant; `tokenHash` is passed to every platform SQL function so `fsj.plataforma_actor` re-derives the actor.
 */
export interface SuperAdminSession {
  superadminId: string;
  email: string;
  nombre: string;
  tokenHash: string;
}
