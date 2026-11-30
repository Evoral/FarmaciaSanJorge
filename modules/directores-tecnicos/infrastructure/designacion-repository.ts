/** DB triggers and EXCLUDE constraints are authoritative for all `INV-DT-*` invariants. */
import type { Prisma } from "@/generated/prisma/client";
import type { EstadoUsuario as PrismaEstadoUsuario } from "@/generated/prisma/enums";
import type { CaracterDesignacion } from "../domain/designacion";
import { SELECT_ROL_ADMINISTRADOR, esAdministradorDe } from "@/shared/db/usuario-administrador";

export async function getUsuarioParaDesignar(
  tx: Prisma.TransactionClient,
  tenantId: string,
  usuarioId: string,
): Promise<{ estado: PrismaEstadoUsuario; nombre: string; apellido: string } | null> {
  return tx.usuario.findUnique({
    where: { id: usuarioId, tenantId },
    select: { estado: true, nombre: true, apellido: true },
  });
}

export interface NuevaDesignacionInput {
  tenantId: string;
  usuarioId: string;
  caracter: CaracterDesignacion;
  matricula: string;
  expedienteDesignacion: string | null;
  vigenteDesde: string;
  registradoPorId: string;
}

export async function insertDesignacion(tx: Prisma.TransactionClient, input: NuevaDesignacionInput): Promise<{ id: string }> {
  return tx.designacionDirectorTecnico.create({
    data: {
      tenantId: input.tenantId,
      usuarioId: input.usuarioId,
      caracter: input.caracter,
      matricula: input.matricula,
      expedienteDesignacion: input.expedienteDesignacion ?? undefined,
      vigenteDesde: new Date(input.vigenteDesde),
      registradoPorId: input.registradoPorId,
    },
    select: { id: true },
  });
}

export interface DesignacionParaCese {
  id: string;
  usuarioId: string;
  caracter: CaracterDesignacion;
  matricula: string;
  vigenteDesde: Date;
  vigenteHasta: Date | null;
  motivoCese: string | null;
}

export async function getDesignacionParaCese(tx: Prisma.TransactionClient, tenantId: string, designacionId: string): Promise<DesignacionParaCese | null> {
  const row = await tx.designacionDirectorTecnico.findUnique({
    where: { id: designacionId, tenantId },
    select: { id: true, usuarioId: true, caracter: true, matricula: true, vigenteDesde: true, vigenteHasta: true, motivoCese: true },
  });
  return row;
}

export interface CesarDesignacionInput {
  tenantId: string;
  designacionId: string;
  vigenteHasta: string;
  motivoCese: string;
}

/** Cese is final: `fsj_app` is only granted UPDATE on `vigente_hasta` and `motivo_cese` (`INV-DT-003`/`004` DB-enforced). */
export async function cesarDesignacion(tx: Prisma.TransactionClient, input: CesarDesignacionInput): Promise<void> {
  await tx.designacionDirectorTecnico.update({
    where: { id: input.designacionId, tenantId: input.tenantId },
    data: {
      vigenteHasta: new Date(input.vigenteHasta),
      motivoCese: input.motivoCese,
    },
  });
}

export interface ListDesignacionesFilter {
  tenantId: string;
  /** `true` = `vigenteHasta IS NULL`; `false` = already ceased; omitted = both. */
  soloVigentes?: boolean;
  page: number;
  pageSize: number;
}

export interface DesignacionListItem {
  id: string;
  usuarioId: string;
  usuarioNombre: string;
  usuarioApellido: string;
  caracter: CaracterDesignacion;
  matricula: string;
  expedienteDesignacion: string | null;
  vigenteDesde: Date;
  vigenteHasta: Date | null;
  motivoCese: string | null;
  registradoEn: Date;
}

export interface ListDesignacionesResult {
  items: DesignacionListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export async function listDesignaciones(tx: Prisma.TransactionClient, filter: ListDesignacionesFilter): Promise<ListDesignacionesResult> {
  const where: Prisma.DesignacionDirectorTecnicoWhereInput = { tenantId: filter.tenantId };
  if (filter.soloVigentes === true) {
    where.vigenteHasta = null;
  } else if (filter.soloVigentes === false) {
    where.vigenteHasta = { not: null };
  }

  const skip = (filter.page - 1) * filter.pageSize;

  const total = await tx.designacionDirectorTecnico.count({ where });
  const rows = await tx.designacionDirectorTecnico.findMany({
    where,
    orderBy: [{ vigenteDesde: "desc" }],
    skip,
    take: filter.pageSize,
    select: {
      id: true,
      usuarioId: true,
      caracter: true,
      matricula: true,
      expedienteDesignacion: true,
      vigenteDesde: true,
      vigenteHasta: true,
      motivoCese: true,
      registradoEn: true,
      usuario: { select: { nombre: true, apellido: true } },
    },
  });

  return {
    items: rows.map((row) => ({
      id: row.id,
      usuarioId: row.usuarioId,
      usuarioNombre: row.usuario.nombre,
      usuarioApellido: row.usuario.apellido,
      caracter: row.caracter,
      matricula: row.matricula,
      expedienteDesignacion: row.expedienteDesignacion,
      vigenteDesde: row.vigenteDesde,
      vigenteHasta: row.vigenteHasta,
      motivoCese: row.motivoCese,
      registradoEn: row.registradoEn,
    })),
    total,
    page: filter.page,
    pageSize: filter.pageSize,
  };
}

// Direct WHERE against today's date; `fsj.es_dt_vigente()` is for a specific business date (e.g. `cierre.fecha`).

export interface DtVigenteHoyItem {
  designacionId: string;
  usuarioId: string;
  usuarioNombre: string;
  usuarioApellido: string;
  matricula: string;
  vigenteDesde: Date;
}

export interface DtVigenteHoyResult {
  titular: DtVigenteHoyItem | null;
  suplentes: DtVigenteHoyItem[];
}

export async function dtVigenteHoy(tx: Prisma.TransactionClient, tenantId: string): Promise<DtVigenteHoyResult> {
  const hoy = new Date();
  hoy.setUTCHours(0, 0, 0, 0);

  const rows = await tx.designacionDirectorTecnico.findMany({
    where: {
      tenantId,
      vigenteDesde: { lte: hoy },
      OR: [{ vigenteHasta: null }, { vigenteHasta: { gte: hoy } }],
    },
    orderBy: [{ vigenteDesde: "desc" }],
    select: {
      id: true,
      usuarioId: true,
      caracter: true,
      matricula: true,
      vigenteDesde: true,
      usuario: { select: { nombre: true, apellido: true } },
    },
  });

  function toItem(row: (typeof rows)[number]): DtVigenteHoyItem {
    return {
      designacionId: row.id,
      usuarioId: row.usuarioId,
      usuarioNombre: row.usuario.nombre,
      usuarioApellido: row.usuario.apellido,
      matricula: row.matricula,
      vigenteDesde: row.vigenteDesde,
    };
  }

  // INV-DT-002 guarantees at most one vigente TITULAR; defensive `find` avoids throwing on unexpected DB state.
  const titular = rows.find((row) => row.caracter === "TITULAR");
  const suplentes = rows.filter((row) => row.caracter === "SUPLENTE");

  return {
    titular: titular ? toItem(titular) : null,
    suplentes: suplentes.map(toItem),
  };
}

export interface UsuarioElegible {
  id: string;
  nombre: string;
  apellido: string;
  dni: string;
  esAdministrador: boolean;
}

export async function listUsuariosElegibles(tx: Prisma.TransactionClient, tenantId: string): Promise<UsuarioElegible[]> {
  const rows = await tx.usuario.findMany({
    where: {
      tenantId,
      estado: "ACTIVO",
      esTecnico: false,
      rolesAsignados: { some: { rol: { codigo: "DIRECTOR_TECNICO" } } },
    },
    orderBy: [{ apellido: "asc" }, { nombre: "asc" }],
    select: { id: true, nombre: true, apellido: true, dni: true, ...SELECT_ROL_ADMINISTRADOR },
  });
  return rows.map((row) => ({ id: row.id, nombre: row.nombre, apellido: row.apellido, dni: row.dni, esAdministrador: esAdministradorDe(row) }));
}
