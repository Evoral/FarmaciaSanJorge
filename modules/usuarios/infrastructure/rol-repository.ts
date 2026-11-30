/**
 * Per-tenant role repository. Filters `tenantId` explicitly on top of RLS; listings hide
 * `SISTEMA`, while lookups by id/codigo return it so use cases can reject it explicitly.
 */
import type { Prisma } from "@/generated/prisma/client";
import { categoriaDePermiso, isPermiso, esPermisoAsignableARol, PERMISO_CODES, PERMISOS_DE_ADMINISTRADOR, type Permiso } from "@/modules/auth/domain/permisos";
import { ROL_SISTEMA, type PermisoCatalogo } from "../domain/roles";

export interface RolDetalle {
  id: string;
  codigo: string;
  nombre: string;
  descripcion: string | null;
  esAdministrador: boolean;
  permisos: Permiso[];
  cantidadUsuarios: number;
  cantidadUsuariosDeSector: number;
}

const ROL_DETALLE_SELECT = {
  id: true,
  codigo: true,
  nombre: true,
  descripcion: true,
  esAdministrador: true,
  permisos: { select: { permiso: { select: { codigo: true } } } },
  asignaciones: { select: { usuario: { select: { esSector: true } } } },
} as const;

type RolDetalleRow = Prisma.RolGetPayload<{ select: typeof ROL_DETALLE_SELECT }>;

function permisosEfectivos(esAdministrador: boolean, codigos: readonly string[]): Permiso[] {
  if (esAdministrador) return [...PERMISOS_DE_ADMINISTRADOR].sort();
  // Never trust an unrecognized DB string into the Permiso union.
  return codigos.filter(isPermiso).sort();
}

function toRolDetalle(row: RolDetalleRow): RolDetalle {
  return {
    id: row.id,
    codigo: row.codigo,
    nombre: row.nombre,
    descripcion: row.descripcion,
    esAdministrador: row.esAdministrador,
    permisos: permisosEfectivos(
      row.esAdministrador,
      row.permisos.map((p) => p.permiso.codigo),
    ),
    cantidadUsuarios: row.asignaciones.length,
    cantidadUsuariosDeSector: row.asignaciones.filter((asignacion) => asignacion.usuario.esSector).length,
  };
}

export async function listRolesDelTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<RolDetalle[]> {
  const rows = await tx.rol.findMany({
    where: { tenantId, codigo: { not: ROL_SISTEMA } },
    orderBy: [{ esAdministrador: "desc" }, { nombre: "asc" }],
    select: ROL_DETALLE_SELECT,
  });
  return rows.map(toRolDetalle);
}

export async function findRolById(tx: Prisma.TransactionClient, tenantId: string, rolId: string): Promise<RolDetalle | null> {
  const row = await tx.rol.findUnique({ where: { tenantId_id: { tenantId, id: rolId } }, select: ROL_DETALLE_SELECT });
  return row ? toRolDetalle(row) : null;
}

/** Row-locks the role (`FOR UPDATE`) so concurrent edits/deletes serialize and see committed permisos. */
export async function lockRol(tx: Prisma.TransactionClient, tenantId: string, rolId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT r.id FROM fsj.rol r
    WHERE r.tenant_id = ${tenantId}::uuid AND r.id = ${rolId}::uuid
    FOR UPDATE
  `;
  return rows.length === 1;
}

export async function listCodigosDeRol(tx: Prisma.TransactionClient, tenantId: string): Promise<Set<string>> {
  const rows = await tx.rol.findMany({ where: { tenantId }, select: { codigo: true } });
  return new Set(rows.map((row) => row.codigo));
}

export async function existeNombreDeRol(tx: Prisma.TransactionClient, tenantId: string, nombre: string, excludeRolId?: string): Promise<boolean> {
  const row = await tx.rol.findFirst({
    where: {
      tenantId,
      nombre: { equals: nombre, mode: "insensitive" },
      ...(excludeRolId ? { id: { not: excludeRolId } } : {}),
    },
    select: { id: true },
  });
  return row !== null;
}

export interface NuevoRolInput {
  tenantId: string;
  codigo: string;
  nombre: string;
  descripcion: string | null;
}

export async function insertRol(tx: Prisma.TransactionClient, input: NuevoRolInput): Promise<{ id: string }> {
  return tx.rol.create({
    data: { tenantId: input.tenantId, codigo: input.codigo, nombre: input.nombre, descripcion: input.descripcion },
    select: { id: true },
  });
}

export async function updateDatosDeRol(
  tx: Prisma.TransactionClient,
  tenantId: string,
  rolId: string,
  datos: { nombre: string; descripcion: string | null },
): Promise<void> {
  await tx.rol.update({ where: { tenantId_id: { tenantId, id: rolId } }, data: { nombre: datos.nombre, descripcion: datos.descripcion } });
}

export async function reemplazarPermisosDeRol(
  tx: Prisma.TransactionClient,
  tenantId: string,
  rolId: string,
  permisos: readonly Permiso[],
): Promise<void> {
  const catalogo = await tx.permiso.findMany({ where: { codigo: { in: [...permisos] } }, select: { id: true, codigo: true } });
  if (catalogo.length !== new Set(permisos).size) {
    throw new Error("reemplazarPermisosDeRol: a permiso is missing from fsj.permiso -- PERMISO_CODES and the catalog drifted (tests/db/auth-permisos.test.ts).");
  }
  const deseados = new Set(catalogo.map((p) => p.id));

  const actuales = await tx.rolPermiso.findMany({ where: { tenantId, rolId }, select: { permisoId: true } });
  const actualesIds = new Set(actuales.map((p) => p.permisoId));

  const aQuitar = [...actualesIds].filter((id) => !deseados.has(id));
  const aAgregar = [...deseados].filter((id) => !actualesIds.has(id));

  if (aQuitar.length > 0) {
    await tx.rolPermiso.deleteMany({ where: { tenantId, rolId, permisoId: { in: aQuitar } } });
  }
  if (aAgregar.length > 0) {
    await tx.rolPermiso.createMany({ data: aAgregar.map((permisoId) => ({ tenantId, rolId, permisoId })) });
  }
}

export async function deleteRol(tx: Prisma.TransactionClient, tenantId: string, rolId: string): Promise<void> {
  await tx.rol.delete({ where: { tenantId_id: { tenantId, id: rolId } } });
}

export async function codigosDeRolesDelUsuario(tx: Prisma.TransactionClient, tenantId: string, usuarioId: string): Promise<string[]> {
  const rows = await tx.usuarioRol.findMany({
    where: { tenantId, usuarioId },
    select: { rol: { select: { codigo: true } } },
  });
  return rows.map((row) => row.rol.codigo);
}

export interface RolAsignableRow {
  id: string;
  codigo: string;
  nombre: string;
  esAdministrador: boolean;
  permisos: Permiso[];
}

export async function findRolesPorCodigo(tx: Prisma.TransactionClient, tenantId: string, codigos: readonly string[]): Promise<RolAsignableRow[]> {
  const rows = await tx.rol.findMany({
    where: { tenantId, codigo: { in: [...codigos] } },
    select: {
      id: true,
      codigo: true,
      nombre: true,
      esAdministrador: true,
      permisos: { select: { permiso: { select: { codigo: true } } } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    codigo: row.codigo,
    nombre: row.nombre,
    esAdministrador: row.esAdministrador,
    permisos: permisosEfectivos(
      row.esAdministrador,
      row.permisos.map((p) => p.permiso.codigo),
    ),
  }));
}

export interface RolOpcion {
  codigo: string;
  nombre: string;
}

export async function listRolesAsignables(tx: Prisma.TransactionClient, tenantId: string): Promise<RolOpcion[]> {
  return tx.rol.findMany({
    where: { tenantId, codigo: { not: ROL_SISTEMA } },
    orderBy: { nombre: "asc" },
    select: { codigo: true, nombre: true },
  });
}

export async function listCatalogoPermisos(tx: Prisma.TransactionClient): Promise<PermisoCatalogo[]> {
  const rows = await tx.permiso.findMany({ select: { codigo: true, descripcion: true } });
  const orden = new Map<string, number>(PERMISO_CODES.map((codigo, index) => [codigo, index]));
  return rows
    .filter((row): row is { codigo: Permiso; descripcion: string | null } => esPermisoAsignableARol(row.codigo))
    .sort((a, b) => orden.get(a.codigo)! - orden.get(b.codigo)!)
    .map((row) => ({ codigo: row.codigo, descripcion: row.descripcion ?? row.codigo, categoria: categoriaDePermiso(row.codigo) }));
}
