/**
 * Read-only access to `fsj.registro_auditoria` (append-only by DB trigger and
 * revoked grants). Uses keyset pagination + `pageSize + 1` instead of `OFFSET`
 * or `COUNT(*)` because the table grows without purge.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { TipoAccion } from "@/generated/prisma/enums";
import { encodeCursor } from "../domain/cursor";
import type { AuditoriaCursor } from "../domain/cursor";
import { SELECT_ROL_ADMINISTRADOR, esAdministradorDe } from "@/shared/db/usuario-administrador";

export interface AuditoriaFiltro {
  tenantId: string;
  entidad?: string;
  entidadId?: string;
  usuarioId?: string;
  accion?: TipoAccion;
  /** Inclusive lower bound (start of "Desde" jornada). */
  desde?: Date;
  /** Exclusive upper bound (start of the day after "Hasta" jornada). */
  hastaExclusivo?: Date;
  cursor?: AuditoriaCursor;
  pageSize: number;
}

export interface AuditoriaRow {
  id: string;
  entidad: string;
  entidadId: string;
  accion: TipoAccion;
  valorAnterior: Prisma.JsonValue | null;
  valorNuevo: Prisma.JsonValue | null;
  motivo: string | null;
  autorizadoPorId: string | null;
  /** Null for rows written before IP capture or outside an HTTP request. */
  ip: string | null;
  contexto: Prisma.JsonValue | null;
  ocurridoEn: Date;
  usuario: { id: string; nombre: string; apellido: string; esAdministrador: boolean };
  autorizadoPor: { nombre: string; apellido: string; esAdministrador: boolean } | null;
}

export interface AuditoriaListResult {
  items: AuditoriaRow[];
  nextCursor: string | null;
}

function buildWhere(filtro: AuditoriaFiltro): Prisma.RegistroAuditoriaWhereInput {
  const conditions: Prisma.RegistroAuditoriaWhereInput[] = [{ tenantId: filtro.tenantId }];

  if (filtro.entidad) conditions.push({ entidad: filtro.entidad });
  if (filtro.entidadId) conditions.push({ entidadId: filtro.entidadId });
  if (filtro.usuarioId) conditions.push({ usuarioId: filtro.usuarioId });
  if (filtro.accion) conditions.push({ accion: filtro.accion });
  if (filtro.desde) conditions.push({ ocurridoEn: { gte: filtro.desde } });
  if (filtro.hastaExclusivo) conditions.push({ ocurridoEn: { lt: filtro.hastaExclusivo } });

  if (filtro.cursor) {
    const { ocurridoEn, id } = filtro.cursor;
    conditions.push({
      OR: [{ ocurridoEn: { lt: ocurridoEn } }, { AND: [{ ocurridoEn }, { id: { lt: id } }] }],
    });
  }

  return { AND: conditions };
}

export async function listRegistroAuditoria(tx: Prisma.TransactionClient, filtro: AuditoriaFiltro): Promise<AuditoriaListResult> {
  const rows = await tx.registroAuditoria.findMany({
    where: buildWhere(filtro),
    orderBy: [{ ocurridoEn: "desc" }, { id: "desc" }],
    take: filtro.pageSize + 1,
    select: {
      id: true,
      entidad: true,
      entidadId: true,
      accion: true,
      valorAnterior: true,
      valorNuevo: true,
      motivo: true,
      autorizadoPorId: true,
      ip: true,
      contexto: true,
      ocurridoEn: true,
      usuario: { select: { id: true, nombre: true, apellido: true, ...SELECT_ROL_ADMINISTRADOR } },
      autorizadoPor: { select: { nombre: true, apellido: true, ...SELECT_ROL_ADMINISTRADOR } },
    },
  });

  const hasMore = rows.length > filtro.pageSize;
  const items = (hasMore ? rows.slice(0, filtro.pageSize) : rows).map(({ usuario, autorizadoPor, ...row }) => ({
    ...row,
    usuario: { id: usuario.id, nombre: usuario.nombre, apellido: usuario.apellido, esAdministrador: esAdministradorDe(usuario) },
    autorizadoPor: autorizadoPor ? { nombre: autorizadoPor.nombre, apellido: autorizadoPor.apellido, esAdministrador: esAdministradorDe(autorizadoPor) } : null,
  }));
  const last = items[items.length - 1];
  const nextCursor = hasMore && last ? encodeCursor({ ocurridoEn: last.ocurridoEn, id: last.id }) : null;

  return { items, nextCursor };
}

/** Tenant's `zona_horaria` so date filters align with pharmacy local days, not UTC. */
export async function getZonaHorariaTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { zonaHoraria: true } });
  return tenant.zonaHoraria;
}

export interface UsuarioFiltroOption {
  id: string;
  nombre: string;
  apellido: string;
  esAdministrador: boolean;
}

/** Excludes the per-tenant SISTEMA technical user (`esTecnico: false`) from the filter dropdown. */
export async function listUsuariosParaFiltro(tx: Prisma.TransactionClient, tenantId: string): Promise<UsuarioFiltroOption[]> {
  const rows = await tx.usuario.findMany({
    where: { tenantId, esTecnico: false },
    orderBy: [{ apellido: "asc" }, { nombre: "asc" }],
    select: { id: true, nombre: true, apellido: true, ...SELECT_ROL_ADMINISTRADOR },
  });
  return rows.map((row) => ({ id: row.id, nombre: row.nombre, apellido: row.apellido, esAdministrador: esAdministradorDe(row) }));
}
