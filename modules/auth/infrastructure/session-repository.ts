import type { Prisma } from "@/generated/prisma/client";
import { getPrismaClient } from "@/shared/db/client";
import { withTenantTransaction } from "@/shared/db/transaction";
import { PERMISOS_CON_PIN_SIEMPRE, isPermiso, permisosEfectivos, type Permiso } from "../domain/permisos";
import { esSoloAdministrador } from "../domain/pasos-pendientes";
import { METODOS_SIEMPRE_HABILITADOS, esMetodoConfigurable } from "../domain/verificacion/catalogo";
import type { MetodoVerificacion } from "../domain/verificacion/metodo";

export interface NewSesionRow {
  tenantId: string;
  usuarioId: string;
  tokenHash: string;
  ip: string | null;
  userAgent: string | null;
  expiraEn: Date;
}

export interface SesionRow {
  id: string;
  tenantId: string;
  usuarioId: string;
  creadaEn: Date;
  ultimoUsoEn: Date;
  expiraEn: Date;
  revocadaEn: Date | null;
  reautenticadaEn: Date | null;
}

const SESION_ROW_SELECT = {
  id: true,
  tenantId: true,
  usuarioId: true,
  creadaEn: true,
  ultimoUsoEn: true,
  expiraEn: true,
  revocadaEn: true,
  reautenticadaEn: true,
} as const;

/** Uses an already-open tenant transaction so callers (e.g. `login()`) stay atomic without nesting a second Prisma transaction. */
export async function insertSesionInTx(tx: Prisma.TransactionClient, row: NewSesionRow): Promise<SesionRow> {
  return tx.sesion.create({
    data: {
      tenantId: row.tenantId,
      usuarioId: row.usuarioId,
      tokenHash: row.tokenHash,
      ip: row.ip ?? undefined,
      userAgent: row.userAgent ?? undefined,
      expiraEn: row.expiraEn,
    },
    select: SESION_ROW_SELECT,
  });
}

/** `tenantId` must come from an authenticated/verified source, never from client input. */
export async function insertSesion(row: NewSesionRow): Promise<SesionRow> {
  return withTenantTransaction(row.tenantId, (tx) => insertSesionInTx(tx, row));
}

/**
 * RLS bootstrap only: resolves a session's tenant via `fsj.sesion_resolve_tenant` (`SECURITY DEFINER`)
 * without `withTenantTransaction` (no tenant yet) or `withPlatformTransaction` (RLS would hide the row).
 * All actual validity checks run afterwards inside the tenant-scoped path.
 */
export async function resolveSessionTenant(tokenHash: string): Promise<string | null> {
  const prisma = getPrismaClient();
  const rows = await prisma.$queryRaw<{ tenant_id: string | null }[]>`
    SELECT fsj.sesion_resolve_tenant(${tokenHash}) AS tenant_id
  `;
  return rows[0]?.tenant_id ?? null;
}

export interface UsuarioConPermisos {
  id: string;
  tenantId: string;
  email: string;
  nombre: string;
  apellido: string;
  estado: string;
  /** Shared session per work area (openspec/specs/cuentas-de-sector/spec.md). */
  esSector: boolean;
  esTecnico: boolean;
  debeCambiarPassword: boolean;
  /** Hash itself is never exposed. */
  tienePin: boolean;
  soloAdministrador: boolean;
  permisos: ReadonlySet<Permiso>;
}

/** Loads usuario with effective permission union (`esAdministrador` expands to `PERMISOS_DE_ADMINISTRADOR`; sector accounts exclude `PERMISOS_VEDADOS_A_SECTOR`). */
export async function loadUsuarioConPermisos(
  tx: Prisma.TransactionClient,
  usuarioId: string,
): Promise<UsuarioConPermisos | null> {
  const usuario = await tx.usuario.findUnique({
    where: { id: usuarioId },
    select: USUARIO_CON_PERMISOS_SELECT,
  });
  if (!usuario) return null;
  return toUsuarioConPermisos(usuario);
}

const USUARIO_CON_PERMISOS_SELECT = {
  id: true,
  tenantId: true,
  email: true,
  nombre: true,
  apellido: true,
  estado: true,
  esSector: true,
  esTecnico: true,
  debeCambiarPassword: true,
  pinHash: true,
  rolesAsignados: {
    select: {
      rol: {
        select: {
          esAdministrador: true,
          permisos: { select: { permiso: { select: { codigo: true } } } },
        },
      },
    },
  },
} as const;

type UsuarioConPermisosRow = Prisma.UsuarioGetPayload<{ select: typeof USUARIO_CON_PERMISOS_SELECT }>;

export interface SesionCompleta {
  sesion: SesionRow;
  usuario: UsuarioConPermisos;
  tenantFechaBaja: Date | null;
  /** SUSPENDIDO tenants' sessions are rejected (openspec/specs/plataforma/spec.md P11). */
  tenantEstado: "ACTIVO" | "SUSPENDIDO";
}

/** Single-round-trip read inside a tenant-scoped transaction (`fsj.tenant` is RLS-scoped). */
export async function findSesionCompletaByTokenHash(tx: Prisma.TransactionClient, tokenHash: string): Promise<SesionCompleta | null> {
  const fila = await tx.sesion.findUnique({
    where: { tokenHash },
    select: {
      ...SESION_ROW_SELECT,
      usuario: { select: { ...USUARIO_CON_PERMISOS_SELECT, tenant: { select: { fechaBaja: true, estado: true } } } },
    },
  });
  if (!fila) return null;

  const { usuario, ...sesion } = fila;
  return { sesion, usuario: toUsuarioConPermisos(usuario), tenantFechaBaja: usuario.tenant.fechaBaja, tenantEstado: usuario.tenant.estado };
}

function toUsuarioConPermisos(usuario: UsuarioConPermisosRow): UsuarioConPermisos {
  const permisos = permisosEfectivos(
    usuario.rolesAsignados.map((asignacion) => ({
      esAdministrador: asignacion.rol.esAdministrador,
      permisos: asignacion.rol.permisos.map((rolPermiso) => rolPermiso.permiso.codigo),
    })),
    usuario.esSector,
  );

  return {
    id: usuario.id,
    tenantId: usuario.tenantId,
    email: usuario.email,
    nombre: usuario.nombre,
    apellido: usuario.apellido,
    estado: usuario.estado,
    esSector: usuario.esSector,
    esTecnico: usuario.esTecnico,
    debeCambiarPassword: usuario.debeCambiarPassword,
    tienePin: usuario.pinHash !== null,
    soloAdministrador: esSoloAdministrador(usuario.rolesAsignados.map((asignacion) => asignacion.rol)),
    permisos,
  };
}

/** Acciones requiring an empleado's PIN in a cuenta de sector (`fsj.accion_con_pin` plus `PERMISOS_CON_PIN_SIEMPRE`). */
export async function loadPermisosConPin(tx: Prisma.TransactionClient, tenantId: string): Promise<ReadonlySet<Permiso>> {
  const filas = await tx.accionConPin.findMany({ where: { tenantId }, select: { permiso: { select: { codigo: true } } } });
  const permisos = new Set<Permiso>(PERMISOS_CON_PIN_SIEMPRE);
  for (const fila of filas) {
    if (isPermiso(fila.permiso.codigo)) permisos.add(fila.permiso.codigo);
  }
  return permisos;
}

/** Verification methods enabled for a farmacia (the always-on ones plus rows in `fsj.metodo_verificacion_habilitado` that exist in the catalog). */
export async function loadMetodosHabilitados(
  tx: Prisma.TransactionClient,
  tenantId: string,
): Promise<ReadonlySet<MetodoVerificacion>> {
  const filas = await tx.metodoVerificacionHabilitado.findMany({ where: { tenantId }, select: { metodo: true } });
  const metodos = new Set<MetodoVerificacion>(METODOS_SIEMPRE_HABILITADOS);
  for (const fila of filas) {
    if (esMetodoConfigurable(fila.metodo)) metodos.add(fila.metodo);
  }
  return metodos;
}

export async function findSesionById(tx: Prisma.TransactionClient, sesionId: string): Promise<SesionRow | null> {
  return tx.sesion.findUnique({
    where: { id: sesionId },
    select: SESION_ROW_SELECT,
  });
}

export async function findSesionByTokenHash(tx: Prisma.TransactionClient, tokenHash: string): Promise<SesionRow | null> {
  return tx.sesion.findUnique({
    where: { tokenHash },
    select: SESION_ROW_SELECT,
  });
}

/** Bumps `ultimo_uso_en` only (`expira_en` is fixed at creation; only `ultimo_uso_en`, `revocada_en`, `reautenticada_en` are grantable columns). */
export async function touchSesion(tx: Prisma.TransactionClient, sesionId: string, now: Date): Promise<void> {
  await tx.sesion.update({ where: { id: sesionId }, data: { ultimoUsoEn: now } });
}

export async function revokeSesion(tx: Prisma.TransactionClient, sesionId: string, now: Date): Promise<void> {
  await tx.sesion.update({ where: { id: sesionId }, data: { revocadaEn: now } });
}

/** Revokes all active sessions for a usuario (password change, suspend/baja, credential reset). */
export async function revokeAllSesionesForUsuario(
  tx: Prisma.TransactionClient,
  tenantId: string,
  usuarioId: string,
  now: Date,
): Promise<number> {
  const result = await tx.sesion.updateMany({
    where: { tenantId, usuarioId, revocadaEn: null },
    data: { revocadaEn: now },
  });
  return result.count;
}

/** Revokes all active sessions for a usuario except `keepSesionId` (`cambiarPassword` keeps the current session alive). */
export async function revokeOtherSesionesForUsuario(
  tx: Prisma.TransactionClient,
  tenantId: string,
  usuarioId: string,
  keepSesionId: string,
  now: Date,
): Promise<number> {
  const result = await tx.sesion.updateMany({
    where: { tenantId, usuarioId, revocadaEn: null, id: { not: keepSesionId } },
    data: { revocadaEn: now },
  });
  return result.count;
}

export async function marcarReautenticada(tx: Prisma.TransactionClient, sesionId: string, now: Date): Promise<void> {
  await tx.sesion.update({ where: { id: sesionId }, data: { reautenticadaEn: now } });
}
