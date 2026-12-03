/**
 * Usuario repository. Filters `tenantId` explicitly on top of RLS and excludes `es_tecnico = true`
 * so the per-tenant technical user is never exposed in admin listings or actions.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { EstadoUsuario as PrismaEstadoUsuario } from "@/generated/prisma/enums";
import { esSoloAdministrador } from "@/modules/auth/domain/pasos-pendientes";

export interface ListUsuariosFilter {
  tenantId: string;
  search?: string;
  estado?: PrismaEstadoUsuario;
  rolCodigo?: string;
  page: number;
  pageSize: number;
}

export interface UsuarioListItem {
  id: string;
  nombre: string;
  apellido: string;
  email: string;
  dni: string;
  estado: PrismaEstadoUsuario;
  ultimoAcceso: Date | null;
  esSector: boolean;
  roles: { codigo: string; nombre: string }[];
}

export interface ListUsuariosResult {
  items: UsuarioListItem[];
  total: number;
  page: number;
  pageSize: number;
}

function buildListWhere(filter: ListUsuariosFilter): Prisma.UsuarioWhereInput {
  const where: Prisma.UsuarioWhereInput = {
    tenantId: filter.tenantId,
    esTecnico: false,
  };

  if (filter.search && filter.search.trim().length > 0) {
    const term = filter.search.trim();
    where.OR = [
      { nombre: { contains: term, mode: "insensitive" } },
      { apellido: { contains: term, mode: "insensitive" } },
      { email: { contains: term, mode: "insensitive" } },
      { dni: { contains: term, mode: "insensitive" } },
    ];
  }

  if (filter.estado) {
    where.estado = filter.estado;
  }

  if (filter.rolCodigo) {
    where.rolesAsignados = { some: { rol: { tenantId: filter.tenantId, codigo: filter.rolCodigo } } };
  }

  return where;
}

export async function listUsuarios(tx: Prisma.TransactionClient, filter: ListUsuariosFilter): Promise<ListUsuariosResult> {
  const where = buildListWhere(filter);
  const skip = (filter.page - 1) * filter.pageSize;

  const total = await tx.usuario.count({ where });
  const rows = await tx.usuario.findMany({
    where,
    orderBy: [{ apellido: "asc" }, { nombre: "asc" }],
    skip,
    take: filter.pageSize,
    select: {
      id: true,
      nombre: true,
      apellido: true,
      email: true,
      dni: true,
      estado: true,
      ultimoAcceso: true,
      esSector: true,
      rolesAsignados: { select: { rol: { select: { codigo: true, nombre: true } } }, orderBy: { rol: { nombre: "asc" } } },
    },
  });

  return {
    items: rows.map((row) => ({
      id: row.id,
      nombre: row.nombre,
      apellido: row.apellido,
      email: row.email,
      dni: row.dni,
      estado: row.estado,
      ultimoAcceso: row.ultimoAcceso,
      esSector: row.esSector,
      roles: row.rolesAsignados.map((asignacion) => ({ codigo: asignacion.rol.codigo, nombre: asignacion.rol.nombre })),
    })),
    total,
    page: filter.page,
    pageSize: filter.pageSize,
  };
}

export interface UsuarioDetalle {
  id: string;
  nombre: string;
  apellido: string;
  email: string;
  dni: string;
  estado: PrismaEstadoUsuario;
  numeroMatricula: string | null;
  creadoEn: Date;
  ultimoAcceso: Date | null;
  fechaBaja: Date | null;
  motivoBaja: string | null;
  esSector: boolean;
  roles: string[];
  /** openspec/specs/contrasena-temporal/spec.md: booleans only -- hash never leaves this file. */
  pinConfigurado: boolean;
  pinBloqueado: boolean;
  tieneHuella: boolean;
  soloAdministrador: boolean;
}

export async function getUsuarioDetalle(tx: Prisma.TransactionClient, tenantId: string, usuarioId: string): Promise<UsuarioDetalle | null> {
  const row = await tx.usuario.findUnique({
    where: { id: usuarioId, tenantId },
    select: {
      id: true,
      nombre: true,
      apellido: true,
      email: true,
      dni: true,
      estado: true,
      numeroMatricula: true,
      creadoEn: true,
      ultimoAcceso: true,
      fechaBaja: true,
      motivoBaja: true,
      esTecnico: true,
      esSector: true,
      pinHash: true,
      pinBloqueado: true,
      credencialesOperador: { where: { metodo: "HUELLA" }, select: { metodo: true } },
      rolesAsignados: { select: { rol: { select: { codigo: true, esAdministrador: true } } } },
    },
  });
  if (!row || row.esTecnico) return null;

  return {
    id: row.id,
    nombre: row.nombre,
    apellido: row.apellido,
    email: row.email,
    dni: row.dni,
    estado: row.estado,
    numeroMatricula: row.numeroMatricula,
    creadoEn: row.creadoEn,
    ultimoAcceso: row.ultimoAcceso,
    fechaBaja: row.fechaBaja,
    motivoBaja: row.motivoBaja,
    esSector: row.esSector,
    roles: row.rolesAsignados.map((asignacion) => asignacion.rol.codigo),
    pinConfigurado: row.pinHash !== null,
    pinBloqueado: row.pinBloqueado,
    tieneHuella: row.credencialesOperador?.some((c) => c.metodo === "HUELLA") ?? false,
    soloAdministrador: esSoloAdministrador(row.rolesAsignados.map((asignacion) => asignacion.rol)),
  };
}

export interface UsuarioParaAccion {
  id: string;
  estado: PrismaEstadoUsuario;
  esTecnico: boolean;
  esSector: boolean;
  roles: string[];
  nombre: string;
  apellido: string;
  email: string;
  dni: string;
  numeroMatricula: string | null;
}

export async function loadUsuarioParaAccion(tx: Prisma.TransactionClient, tenantId: string, usuarioId: string): Promise<UsuarioParaAccion | null> {
  const row = await tx.usuario.findUnique({
    where: { id: usuarioId, tenantId },
    select: {
      id: true,
      estado: true,
      esTecnico: true,
      esSector: true,
      nombre: true,
      apellido: true,
      email: true,
      dni: true,
      numeroMatricula: true,
      rolesAsignados: { select: { rol: { select: { codigo: true } } } },
    },
  });
  if (!row || row.esTecnico) return null;

  return {
    id: row.id,
    estado: row.estado,
    esTecnico: row.esTecnico,
    esSector: row.esSector,
    nombre: row.nombre,
    apellido: row.apellido,
    email: row.email,
    dni: row.dni,
    numeroMatricula: row.numeroMatricula,
    roles: row.rolesAsignados.map((asignacion) => asignacion.rol.codigo),
  };
}

export interface UsuarioParaRestablecerPin {
  id: string;
  estado: PrismaEstadoUsuario;
  esSector: boolean;
  soloAdministrador: boolean;
  tienePin: boolean;
  pinBloqueado: boolean;
}

export async function loadUsuarioParaRestablecerPin(tx: Prisma.TransactionClient, tenantId: string, usuarioId: string): Promise<UsuarioParaRestablecerPin | null> {
  const row = await tx.usuario.findUnique({
    where: { id: usuarioId, tenantId },
    select: {
      id: true,
      estado: true,
      esTecnico: true,
      esSector: true,
      pinHash: true,
      pinBloqueado: true,
      rolesAsignados: { select: { rol: { select: { esAdministrador: true } } } },
    },
  });
  if (!row || row.esTecnico) return null;

  return {
    id: row.id,
    estado: row.estado,
    esSector: row.esSector,
    soloAdministrador: esSoloAdministrador(row.rolesAsignados.map((asignacion) => asignacion.rol)),
    tienePin: row.pinHash !== null,
    pinBloqueado: row.pinBloqueado,
  };
}

function datosPinLimpio(now: Date) {
  return { pinHash: null, pinIntentosFallidos: 0, pinBloqueado: false, pinActualizadoEn: now };
}

/** Clears PIN only; password, estado and roles stay (openspec/specs/contrasena-temporal/spec.md). */
export async function limpiarPin(tx: Prisma.TransactionClient, usuarioId: string, now: Date): Promise<void> {
  await tx.usuario.update({ where: { id: usuarioId }, data: datosPinLimpio(now) });
}

export async function eliminarCredencialHuellaDeUsuario(tx: Prisma.TransactionClient, tenantId: string, usuarioId: string): Promise<number> {
  const result = await tx.credencialOperador.deleteMany({ where: { tenantId, usuarioId, metodo: "HUELLA" } });
  return result.count;
}

export async function existeEmail(tx: Prisma.TransactionClient, email: string, excludeUsuarioId?: string): Promise<boolean> {
  const row = await tx.usuario.findFirst({
    where: { email, ...(excludeUsuarioId ? { id: { not: excludeUsuarioId } } : {}) },
    select: { id: true },
  });
  return row !== null;
}

export async function existeDni(
  tx: Prisma.TransactionClient,
  tenantId: string,
  dni: string,
  excludeUsuarioId?: string,
): Promise<boolean> {
  const row = await tx.usuario.findFirst({
    where: { tenantId, dni, ...(excludeUsuarioId ? { id: { not: excludeUsuarioId } } : {}) },
    select: { id: true },
  });
  return row !== null;
}

export interface NuevoUsuarioInput {
  tenantId: string;
  nombre: string;
  apellido: string;
  email: string;
  dni: string;
  numeroMatricula: string | null;
  /** Immutable (INV-SEC-002). */
  esSector?: boolean;
  passwordHash: string;
  creadoPorId: string;
}

export async function insertUsuario(tx: Prisma.TransactionClient, input: NuevoUsuarioInput): Promise<{ id: string }> {
  return tx.usuario.create({
    data: {
      tenantId: input.tenantId,
      nombre: input.nombre,
      apellido: input.apellido,
      email: input.email,
      dni: input.dni,
      numeroMatricula: input.numeroMatricula ?? undefined,
      esSector: input.esSector ?? false,
      creadoPorId: input.creadoPorId,
      // Cuentas de sector never change their own password; the admin-set password is definitive.
      passwordHash: input.passwordHash,
      estado: "ACTIVO",
      debeCambiarPassword: !input.esSector,
    },
    select: { id: true },
  });
}

export interface AsignarRolInput {
  tenantId: string;
  usuarioId: string;
  rolCodigo: string;
  asignadoPorId: string;
}

export async function insertUsuarioRol(tx: Prisma.TransactionClient, input: AsignarRolInput): Promise<void> {
  const rol = await tx.rol.findUnique({
    where: { tenantId_codigo: { tenantId: input.tenantId, codigo: input.rolCodigo } },
    select: { id: true },
  });
  if (!rol) {
    throw new Error(`insertUsuarioRol: unknown rol codigo "${input.rolCodigo}" in this tenant -- the use case should have rejected it before reaching the repository.`);
  }
  await tx.usuarioRol.create({
    data: { tenantId: input.tenantId, usuarioId: input.usuarioId, rolId: rol.id, asignadoPorId: input.asignadoPorId },
  });
}

export async function deleteUsuarioRol(tx: Prisma.TransactionClient, tenantId: string, usuarioId: string, rolCodigo: string): Promise<void> {
  const rol = await tx.rol.findUnique({ where: { tenantId_codigo: { tenantId, codigo: rolCodigo } }, select: { id: true } });
  if (!rol) return;
  await tx.usuarioRol.deleteMany({ where: { tenantId, usuarioId, rolId: rol.id } });
}

export interface EditarUsuarioInput {
  id: string;
  nombre: string;
  apellido: string;
  email: string;
  dni: string;
  numeroMatricula: string | null;
}

export interface EditarUsuarioVersion {
  nombre: string;
  apellido: string;
  email: string;
  dni: string;
  numeroMatricula: string | null;
}

/** Optimistic-concurrency CAS using the loaded field values, as `fsj.usuario` has no version column. */
export async function updateUsuarioDatosPersonales(
  tx: Prisma.TransactionClient,
  input: EditarUsuarioInput,
  version: EditarUsuarioVersion,
): Promise<boolean> {
  const result = await tx.usuario.updateMany({
    where: {
      id: input.id,
      nombre: version.nombre,
      apellido: version.apellido,
      email: version.email,
      dni: version.dni,
      numeroMatricula: version.numeroMatricula,
    },
    data: {
      nombre: input.nombre,
      apellido: input.apellido,
      email: input.email,
      dni: input.dni,
      numeroMatricula: input.numeroMatricula ?? null,
    },
  });
  return result.count === 1;
}

export interface CambiarEstadoInput {
  tenantId: string;
  usuarioId: string;
  estadoAnterior: PrismaEstadoUsuario;
  estadoNuevo: PrismaEstadoUsuario;
  motivo: string | null;
  cambiadoPorId: string;
  now: Date;
  bajaColumns?: { fechaBaja: Date; motivoBaja: string };
}

/** Updates estado + historial atomically; clears PIN whenever `estadoNuevo !== "ACTIVO"` (kept on reactivation). */
export async function cambiarEstadoUsuario(tx: Prisma.TransactionClient, input: CambiarEstadoInput): Promise<void> {
  await tx.usuario.update({
    where: { id: input.usuarioId },
    data: {
      estado: input.estadoNuevo,
      ...(input.bajaColumns ? { fechaBaja: input.bajaColumns.fechaBaja, motivoBaja: input.bajaColumns.motivoBaja } : {}),
      ...(input.estadoNuevo !== "ACTIVO" ? datosPinLimpio(input.now) : {}),
    },
  });

  await tx.usuarioEstadoHistorial.create({
    data: {
      tenantId: input.tenantId,
      usuarioId: input.usuarioId,
      estadoAnterior: input.estadoAnterior,
      estadoNuevo: input.estadoNuevo,
      motivo: input.motivo ?? undefined,
      cambiadoPorId: input.cambiadoPorId,
    },
  });
}

/** Replaces password hash and clears login lock; never touches PIN columns (openspec/specs/contrasena-temporal/spec.md). */
export async function restablecerPasswordTemporal(tx: Prisma.TransactionClient, usuarioId: string, passwordHash: string, debeCambiarPassword = true): Promise<void> {
  await tx.usuario.update({
    where: { id: usuarioId },
    data: { passwordHash, debeCambiarPassword, intentosFallidos: 0, bloqueadoHasta: null },
  });
}

export interface UsuarioEstadoHistorialRow {
  id: string;
  estadoAnterior: PrismaEstadoUsuario | null;
  estadoNuevo: PrismaEstadoUsuario;
  motivo: string | null;
  cambiadoEn: Date;
  cambiadoPor: { id: string; nombre: string; apellido: string };
}

export async function listUsuarioEstadoHistorial(tx: Prisma.TransactionClient, usuarioId: string): Promise<UsuarioEstadoHistorialRow[]> {
  const rows = await tx.usuarioEstadoHistorial.findMany({
    where: { usuarioId },
    orderBy: { cambiadoEn: "desc" },
    select: {
      id: true,
      estadoAnterior: true,
      estadoNuevo: true,
      motivo: true,
      cambiadoEn: true,
      cambiadoPor: { select: { id: true, nombre: true, apellido: true } },
    },
  });
  return rows;
}

export async function tieneDesignacionDtVigente(tx: Prisma.TransactionClient, tenantId: string, usuarioId: string): Promise<boolean> {
  const row = await tx.designacionDirectorTecnico.findFirst({
    where: { tenantId, usuarioId, vigenteHasta: null },
    select: { id: true },
  });
  return row !== null;
}
