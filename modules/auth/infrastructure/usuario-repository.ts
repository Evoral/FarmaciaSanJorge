import type { Prisma } from "@/generated/prisma/client";
import { getPrismaClient } from "@/shared/db/client";
import type { PasoPendiente } from "@/shared/auth/pasos";
import { derivarPasosPendientes, esSoloAdministrador } from "../domain/pasos-pendientes";

export interface LoginCandidate {
  tenantId: string;
  usuarioId: string;
  passwordHash: string | null;
  estado: string;
  intentosFallidos: number;
  bloqueadoHasta: Date | null;
}

/**
 * RLS bootstrap only: resolves a usuario via `fsj.usuario_resolve_login` (`SECURITY DEFINER`)
 * without `withTenantTransaction` (no tenant yet). `login()` treats `null` identically to a wrong password.
 */
export async function resolveLoginByEmail(email: string): Promise<LoginCandidate | null> {
  const prisma = getPrismaClient();
  const rows = await prisma.$queryRaw<
    {
      tenant_id: string;
      usuario_id: string;
      password_hash: string | null;
      estado: string;
      intentos_fallidos: number;
      bloqueado_hasta: Date | null;
    }[]
  >`SELECT * FROM fsj.usuario_resolve_login(${email})`;

  const row = rows[0];
  if (!row) return null;

  return {
    tenantId: row.tenant_id,
    usuarioId: row.usuario_id,
    passwordHash: row.password_hash,
    estado: row.estado,
    intentosFallidos: row.intentos_fallidos,
    bloqueadoHasta: row.bloqueado_hasta,
  };
}

export async function loadPasosPendientes(tx: Prisma.TransactionClient, usuarioId: string): Promise<readonly PasoPendiente[]> {
  const row = await tx.usuario.findUnique({
    where: { id: usuarioId },
    select: {
      debeCambiarPassword: true,
      pinHash: true,
      esSector: true,
      esTecnico: true,
      rolesAsignados: { select: { rol: { select: { esAdministrador: true } } } },
    },
  });
  if (!row) return [];
  return derivarPasosPendientes({
    debeCambiarPassword: row.debeCambiarPassword,
    tienePin: row.pinHash !== null,
    esSector: row.esSector,
    esTecnico: row.esTecnico,
    soloAdministrador: esSoloAdministrador(row.rolesAsignados.map((asignacion) => asignacion.rol)),
  });
}

export async function loadEsSoloAdministrador(tx: Prisma.TransactionClient, usuarioId: string): Promise<boolean> {
  const asignaciones = await tx.usuarioRol.findMany({ where: { usuarioId }, select: { rol: { select: { esAdministrador: true } } } });
  return esSoloAdministrador(asignaciones.map((asignacion) => asignacion.rol));
}

export async function recordLoginSuccess(tx: Prisma.TransactionClient, usuarioId: string, now: Date): Promise<void> {
  await tx.usuario.update({
    where: { id: usuarioId },
    data: { intentosFallidos: 0, bloqueadoHasta: null, ultimoAcceso: now },
  });
}

export interface PoliticaBloqueo {
  maxIntentos: number;
  bloqueadoHasta: Date;
}

/** Incremented atomically in SQL so concurrent wrong-password attempts serialize on the row and cannot dodge lockout. */
export async function recordLoginFailure(tx: Prisma.TransactionClient, usuarioId: string, politica: PoliticaBloqueo): Promise<number> {
  const rows = await tx.$queryRaw<{ intentos_fallidos: number }[]>`
    UPDATE fsj.usuario
    SET intentos_fallidos = intentos_fallidos + 1,
        bloqueado_hasta = CASE WHEN intentos_fallidos + 1 >= ${politica.maxIntentos} THEN ${politica.bloqueadoHasta}::timestamptz ELSE NULL END
    WHERE id = ${usuarioId}::uuid
    RETURNING intentos_fallidos
  `;
  return rows[0]?.intentos_fallidos ?? 0;
}

/** Inside a tenant transaction (`fsj.tenant` is RLS-scoped); rejects SUSPENDIDO or dado-de-baja tenants. */
export async function tenantPuedeIniciarSesion(tx: Prisma.TransactionClient, tenantId: string): Promise<boolean> {
  const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { estado: true, fechaBaja: true } });
  return tenant !== null && tenant.estado === "ACTIVO" && tenant.fechaBaja === null;
}

export interface UsuarioEmailRow {
  id: string;
  email: string;
  passwordHash: string | null;
  pinHash: string | null;
  debeCambiarPassword: boolean;
  esSector: boolean;
}

export async function loadUsuarioParaPassword(tx: Prisma.TransactionClient, usuarioId: string): Promise<UsuarioEmailRow | null> {
  return tx.usuario.findUnique({
    where: { id: usuarioId },
    select: { id: true, email: true, passwordHash: true, pinHash: true, debeCambiarPassword: true, esSector: true },
  });
}

/** Only code path that clears `debeCambiarPassword` (openspec/specs/contrasena-temporal/spec.md, CT4). */
export async function completarCambioPasswordTemporal(tx: Prisma.TransactionClient, usuarioId: string, passwordHash: string): Promise<void> {
  await tx.usuario.update({ where: { id: usuarioId }, data: { passwordHash, debeCambiarPassword: false } });
}

export async function updatePasswordHash(tx: Prisma.TransactionClient, usuarioId: string, passwordHash: string): Promise<void> {
  await tx.usuario.update({ where: { id: usuarioId }, data: { passwordHash } });
}

export interface PinEstado {
  pinHash: string | null;
  pinBloqueado: boolean;
  pinIntentosFallidos: number;
}

export async function loadPinEstado(tx: Prisma.TransactionClient, usuarioId: string): Promise<PinEstado | null> {
  return tx.usuario.findUnique({
    where: { id: usuarioId },
    select: { pinHash: true, pinBloqueado: true, pinIntentosFallidos: true },
  });
}

/**
 * Eligible empleados for a cuenta de sector (`identificarPorPin`); a blocked PIN still counts since it is only an identifier there.
 * Never exposes hashes outside `modules/auth`.
 */
export async function loadPinHashesDeOperadores(tx: Prisma.TransactionClient, tenantId: string): Promise<{ id: string; pinHash: string }[]> {
  const rows = await tx.usuario.findMany({
    where: { tenantId, estado: "ACTIVO", esSector: false, esTecnico: false, pinHash: { not: null }, debeCambiarPassword: false },
    select: { id: true, pinHash: true },
  });
  return rows.flatMap((row) => (row.pinHash ? [{ id: row.id, pinHash: row.pinHash }] : []));
}

export async function setPinHash(tx: Prisma.TransactionClient, usuarioId: string, pinHash: string, now: Date): Promise<void> {
  await tx.usuario.update({
    where: { id: usuarioId },
    data: { pinHash, pinIntentosFallidos: 0, pinBloqueado: false, pinActualizadoEn: now },
  });
}

/**
 * Acquires a per-tenant advisory lock so concurrent PIN updates serialize and cannot pick the same PIN.
 * Never exposes hashes outside PIN uniqueness checks.
 */
export async function loadPinHashesDeOtros(tx: Prisma.TransactionClient, tenantId: string, usuarioId: string): Promise<string[]> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('fsj.pin:' || ${tenantId}::text))`;
  const rows = await tx.usuario.findMany({
    where: { tenantId, id: { not: usuarioId }, pinHash: { not: null } },
    select: { pinHash: true },
  });
  return rows.flatMap((row) => (row.pinHash ? [row.pinHash] : []));
}

/** Called unconditionally on password re-auth success to reset and unblock the PIN (idempotent). */
export async function resetPinLockout(tx: Prisma.TransactionClient, usuarioId: string): Promise<void> {
  await tx.usuario.update({ where: { id: usuarioId }, data: { pinIntentosFallidos: 0, pinBloqueado: false } });
}

/** Incremented atomically in SQL so parallel guesses at a 4-digit PIN cannot dodge `pin_bloqueado`. */
export async function recordPinFailure(tx: Prisma.TransactionClient, usuarioId: string, maxIntentos: number): Promise<number> {
  const rows = await tx.$queryRaw<{ pin_intentos_fallidos: number }[]>`
    UPDATE fsj.usuario
    SET pin_intentos_fallidos = pin_intentos_fallidos + 1,
        pin_bloqueado = pin_intentos_fallidos + 1 >= ${maxIntentos}
    WHERE id = ${usuarioId}::uuid
    RETURNING pin_intentos_fallidos
  `;
  return rows[0]?.pin_intentos_fallidos ?? 0;
}
