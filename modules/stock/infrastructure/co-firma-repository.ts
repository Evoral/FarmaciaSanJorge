/** Reads `fsj.usuario` directly because module boundaries prevent importing `modules/auth` or `modules/directores-tecnicos` infrastructure. */
import type { Prisma } from "@/generated/prisma/client";

export interface DtCandidato {
  usuarioId: string;
  passwordHash: string | null;
  estado: string;
  intentosFallidos: number;
  bloqueadoHasta: Date | null;
  debeCambiarPassword: boolean;
}

/** Scoped to `tenantId` so a cross-tenant id is indistinguishable from "does not exist". */
export async function resolveDtCandidato(tx: Prisma.TransactionClient, tenantId: string, dtUsuarioId: string): Promise<DtCandidato | null> {
  const row = await tx.usuario.findUnique({
    where: { id: dtUsuarioId, tenantId },
    select: { id: true, passwordHash: true, estado: true, intentosFallidos: true, bloqueadoHasta: true, debeCambiarPassword: true },
  });
  if (!row) return null;
  return {
    usuarioId: row.id,
    passwordHash: row.passwordHash,
    estado: row.estado,
    intentosFallidos: row.intentosFallidos,
    bloqueadoHasta: row.bloqueadoHasta,
    debeCambiarPassword: row.debeCambiarPassword,
  };
}

/** Mirrors `fsj.movimiento_stock_validar_ajuste`'s `es_dt_vigente` check at the tenant's current jornada. */
export async function esDtVigenteHoy(tx: Prisma.TransactionClient, tenantId: string, dtUsuarioId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ vigente: boolean }[]>`
    SELECT fsj.es_dt_vigente(${dtUsuarioId}::uuid, fsj.jornada_actual(${tenantId}::uuid)) AS vigente
  `;
  return rows[0]?.vigente ?? false;
}

export interface DtParaCoFirma {
  usuarioId: string;
  nombre: string;
  apellido: string;
  /** Also the Administrador: flagged "(Admin)" in the picker (`shared/format/usuario.ts`). */
  esAdministrador: boolean;
}

/**
 * Usuarios currently DT vigente (TITULAR or SUPLENTE, today) -- feeds the
 * co-firma picker on the ajuste form. A DEDICATED read (not
 * `modules/directores-tecnicos/application/list-usuarios-elegibles.ts`,
 * gated on `dt.designar` = ADM only) because the operator registering an
 * ajuste is FAR or DT, never necessarily ADM -- see
 * `modules/stock/application/list-dt-para-co-firma.ts`'s doc comment.
 * Reads `fsj.usuario`/`fsj.designacion_director_tecnico` directly (module
 * boundary, same as every other function in this file).
 */
export async function listDtVigentesParaCoFirma(tx: Prisma.TransactionClient, tenantId: string): Promise<DtParaCoFirma[]> {
  const rows = await tx.$queryRaw<{ usuario_id: string; nombre: string; apellido: string; es_administrador: boolean }[]>`
    SELECT DISTINCT u.id AS usuario_id, u.nombre, u.apellido,
      EXISTS (
        SELECT 1 FROM fsj.usuario_rol ur JOIN fsj.rol r ON r.tenant_id = ur.tenant_id AND r.id = ur.rol_id
        WHERE ur.tenant_id = u.tenant_id AND ur.usuario_id = u.id AND r.es_administrador
      ) AS es_administrador
    FROM fsj.usuario u
    JOIN fsj.designacion_director_tecnico d ON d.tenant_id = u.tenant_id AND d.usuario_id = u.id
    WHERE u.tenant_id = ${tenantId}::uuid
      AND u.debe_cambiar_password = false
      AND fsj.es_dt_vigente(u.id, fsj.jornada_actual(${tenantId}::uuid))
    ORDER BY u.apellido, u.nombre
  `;
  return rows.map((row) => ({ usuarioId: row.usuario_id, nombre: row.nombre, apellido: row.apellido, esAdministrador: row.es_administrador }));
}
