/**
 * Locks the target `usuario` and all ACTIVO `ADMINISTRADOR` rows in a single PK-ordered
 * `SELECT ... FOR UPDATE OF u` (INV-USR-004, avoids deadlocks and `LIMIT` EvalPlanQual races).
 * Callers must load `estadoAnterior` after this lock so concurrent writes cannot corrupt audit history.
 */
import type { Prisma } from "@/generated/prisma/client";

interface LockRow {
  id: string;
  es_admin_activo: boolean;
}

export interface LockUsuarioYAdministradoresActivosResult {
  targetLocked: boolean;
  idsAdminsActivos: string[];
}

export async function lockUsuarioYAdministradoresActivos(
  tx: Prisma.TransactionClient,
  tenantId: string,
  usuarioId: string,
): Promise<LockUsuarioYAdministradoresActivosResult> {
  const rows = await tx.$queryRaw<LockRow[]>`
    SELECT u.id,
           (u.estado = 'ACTIVO' AND EXISTS (
             SELECT 1 FROM fsj.usuario_rol ur
             JOIN fsj.rol r ON r.tenant_id = ur.tenant_id AND r.id = ur.rol_id
             WHERE ur.usuario_id = u.id AND ur.tenant_id = u.tenant_id AND r.codigo = 'ADMINISTRADOR'
           )) AS es_admin_activo
    FROM fsj.usuario u
    WHERE u.tenant_id = ${tenantId}::uuid
      AND (
        u.id = ${usuarioId}::uuid
        OR (u.estado = 'ACTIVO' AND EXISTS (
          SELECT 1 FROM fsj.usuario_rol ur
          JOIN fsj.rol r ON r.tenant_id = ur.tenant_id AND r.id = ur.rol_id
          WHERE ur.usuario_id = u.id AND ur.tenant_id = u.tenant_id AND r.codigo = 'ADMINISTRADOR'
        ))
      )
    ORDER BY u.id
    FOR UPDATE OF u
  `;
  // Re-query under READ COMMITTED after the lock wait: `usuario_rol` is not locked above,
  // so Postgres would not re-evaluate the `EXISTS` predicate if a concurrent tx stripped a role.
  const adminRows = await tx.$queryRaw<{ id: string }[]>`
    SELECT u.id
    FROM fsj.usuario u
    WHERE u.tenant_id = ${tenantId}::uuid
      AND u.estado = 'ACTIVO'
      AND EXISTS (
        SELECT 1 FROM fsj.usuario_rol ur
        JOIN fsj.rol r ON r.tenant_id = ur.tenant_id AND r.id = ur.rol_id
        WHERE ur.usuario_id = u.id AND ur.tenant_id = u.tenant_id AND r.codigo = 'ADMINISTRADOR'
      )
    ORDER BY u.id
  `;
  return {
    targetLocked: rows.some((row) => row.id === usuarioId),
    idsAdminsActivos: adminRows.map((row) => row.id),
  };
}
