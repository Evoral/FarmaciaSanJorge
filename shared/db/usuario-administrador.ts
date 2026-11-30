/** Prisma `select` fragment for a user's ADMINISTRADOR role assignment (at most one), avoiding loading all roles. */
export const SELECT_ROL_ADMINISTRADOR = {
  rolesAsignados: { where: { rol: { esAdministrador: true } }, select: { rolId: true }, take: 1 },
} as const;

export function esAdministradorDe(row: { rolesAsignados: readonly unknown[] }): boolean {
  return row.rolesAsignados.length > 0;
}
