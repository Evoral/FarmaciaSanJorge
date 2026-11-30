import type { Prisma } from "@/generated/prisma/client";

export interface DtCandidato {
  usuarioId: string;
  passwordHash: string | null;
  estado: string;
  intentosFallidos: number;
  bloqueadoHasta: Date | null;
  debeCambiarPassword: boolean;
}

/** Scoped to `tenantId` only to prevent cross-tenant enumeration. */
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

/** `fsj.es_dt_vigente` at the tenant's current jornada (INV-U05). */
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
  esAdministrador: boolean;
}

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

export interface PoliticaBloqueo {
  maxIntentos: number;
  bloqueadoHasta: Date;
}

/** Atomic increment to prevent lost updates under concurrent failures. */
export async function recordCoFirmaFailure(tx: Prisma.TransactionClient, usuarioId: string, politica: PoliticaBloqueo): Promise<number> {
  const rows = await tx.$queryRaw<{ intentos_fallidos: number }[]>`
    UPDATE fsj.usuario
    SET intentos_fallidos = intentos_fallidos + 1,
        bloqueado_hasta = CASE WHEN intentos_fallidos + 1 >= ${politica.maxIntentos} THEN ${politica.bloqueadoHasta}::timestamptz ELSE NULL END
    WHERE id = ${usuarioId}::uuid
    RETURNING intentos_fallidos
  `;
  return rows[0]?.intentos_fallidos ?? 0;
}

export async function recordCoFirmaSuccess(tx: Prisma.TransactionClient, usuarioId: string): Promise<void> {
  await tx.usuario.update({
    where: { id: usuarioId },
    data: { intentosFallidos: 0, bloqueadoHasta: null },
  });
}
