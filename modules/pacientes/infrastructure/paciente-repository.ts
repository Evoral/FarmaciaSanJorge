/**
 * Personal data: never pass paciente fields to any logger.
 * DB unique constraints on CUIL and DNI apply across all rows including dadas de baja (no partial index).
 */
import type { Prisma } from "@/generated/prisma/client";
import { buscarPersonasPorNombre } from "@/shared/db/busqueda-persona";

// Callers must never pass `search` via URL/query string.

export interface ListPacientesFilter {
  tenantId: string;
  search?: string;
  soloVigentes?: boolean;
  page: number;
  pageSize: number;
}

export interface PacienteListItem {
  id: string;
  nombre: string;
  apellido: string;
  dni: string | null;
  telefono: string | null;
  fechaBaja: Date | null;
  motivoBaja: string | null;
}

export interface ListPacientesResult {
  items: PacienteListItem[];
  total: number;
  page: number;
  pageSize: number;
}

async function buildWhere(tx: Prisma.TransactionClient, filter: ListPacientesFilter): Promise<Prisma.PacienteWhereInput> {
  const where: Prisma.PacienteWhereInput = { tenantId: filter.tenantId };

  if (filter.search && filter.search.trim().length > 0) {
    const term = filter.search.trim();
    const porNombre = await buscarPersonasPorNombre(tx, "paciente", filter.tenantId, term);
    where.OR = [{ id: { in: porNombre } }, { dni: { contains: term } }, { cuil: { contains: term } }];
  }
  if (filter.soloVigentes === true) where.fechaBaja = null;
  else if (filter.soloVigentes === false) where.fechaBaja = { not: null };

  return where;
}

export async function listPacientes(tx: Prisma.TransactionClient, filter: ListPacientesFilter): Promise<ListPacientesResult> {
  const where = await buildWhere(tx, filter);
  const skip = (filter.page - 1) * filter.pageSize;

  const total = await tx.paciente.count({ where });
  const rows = await tx.paciente.findMany({
    where,
    orderBy: [{ apellido: "asc" }, { nombre: "asc" }],
    skip,
    take: filter.pageSize,
    select: { id: true, nombre: true, apellido: true, dni: true, telefono: true, fechaBaja: true, motivoBaja: true },
  });

  return { items: rows, total, page: filter.page, pageSize: filter.pageSize };
}

export interface PacienteParaAccion {
  id: string;
  nombre: string;
  apellido: string;
  cuil: string | null;
  dni: string | null;
  telefono: string | null;
  email: string | null;
  fechaNacimiento: Date | null;
  nroCredencial: string | null;
  sexo: string | null;
  aceptaRecordatoriosWhatsapp: boolean;
  domicilio: string | null;
  domicilioEntrega: string | null;
  fechaBaja: Date | null;
  motivoBaja: string | null;
}

const SELECT_PARA_ACCION = {
  id: true,
  nombre: true,
  apellido: true,
  cuil: true,
  dni: true,
  telefono: true,
  email: true,
  fechaNacimiento: true,
  nroCredencial: true,
  sexo: true,
  aceptaRecordatoriosWhatsapp: true,
  domicilio: true,
  domicilioEntrega: true,
  fechaBaja: true,
  motivoBaja: true,
} as const;

export async function getPacienteParaAccion(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<PacienteParaAccion | null> {
  return tx.paciente.findUnique({ where: { id, tenantId }, select: SELECT_PARA_ACCION });
}

/** Acquires `SELECT ... FOR UPDATE` before reading state to serialize concurrent edits/bajas/reactivaciones. */
export async function lockPacienteParaAccion(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.paciente WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE
  `;
  return rows.length === 1;
}

/** Checks all rows including dadas de baja: DB constraint `uq_paciente_cuil` has no `WHERE fecha_baja IS NULL` filter. */
export async function existeCuil(tx: Prisma.TransactionClient, tenantId: string, cuil: string, excludeId?: string): Promise<boolean> {
  const row = await tx.paciente.findFirst({
    where: { tenantId, cuil, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { id: true },
  });
  return row !== null;
}

/** Checks all rows including dadas de baja: DB constraint `uq_paciente_dni` has no `WHERE fecha_baja IS NULL` filter. */
export async function existeDni(tx: Prisma.TransactionClient, tenantId: string, dni: string, excludeId?: string): Promise<boolean> {
  const row = await tx.paciente.findFirst({
    where: { tenantId, dni, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { id: true },
  });
  return row !== null;
}

export interface NuevoPacienteInput {
  tenantId: string;
  nombre: string;
  apellido: string;
  cuil: string | null;
  dni: string | null;
  telefono: string | null;
  email: string | null;
  fechaNacimiento: Date | null;
  nroCredencial: string | null;
  sexo: string | null;
  aceptaRecordatoriosWhatsapp: boolean;
  domicilio: string | null;
  domicilioEntrega: string | null;
}

export async function insertPaciente(tx: Prisma.TransactionClient, input: NuevoPacienteInput): Promise<{ id: string }> {
  return tx.paciente.create({
    data: {
      tenantId: input.tenantId,
      nombre: input.nombre,
      apellido: input.apellido,
      cuil: input.cuil,
      dni: input.dni,
      telefono: input.telefono,
      email: input.email,
      fechaNacimiento: input.fechaNacimiento,
      nroCredencial: input.nroCredencial,
      sexo: input.sexo,
      aceptaRecordatoriosWhatsapp: input.aceptaRecordatoriosWhatsapp,
      domicilio: input.domicilio,
      domicilioEntrega: input.domicilioEntrega,
    },
    select: { id: true },
  });
}

export interface EditarPacienteInput {
  id: string;
  nombre: string;
  apellido: string;
  cuil: string | null;
  dni: string | null;
  telefono: string | null;
  email: string | null;
  fechaNacimiento: Date | null;
  nroCredencial: string | null;
  sexo: string | null;
  aceptaRecordatoriosWhatsapp: boolean;
  domicilio: string | null;
  domicilioEntrega: string | null;
}

export interface EditarPacienteVersion {
  nombre: string;
  apellido: string;
  cuil: string | null;
  dni: string | null;
  telefono: string | null;
  email: string | null;
  fechaNacimiento: Date | null;
  nroCredencial: string | null;
  sexo: string | null;
  aceptaRecordatoriosWhatsapp: boolean;
  domicilio: string | null;
  domicilioEntrega: string | null;
}

export async function updatePacienteDatos(
  tx: Prisma.TransactionClient,
  tenantId: string,
  input: EditarPacienteInput,
  version: EditarPacienteVersion,
): Promise<boolean> {
  const result = await tx.paciente.updateMany({
    where: {
      id: input.id,
      tenantId,
      nombre: version.nombre,
      apellido: version.apellido,
      cuil: version.cuil,
      dni: version.dni,
      telefono: version.telefono,
      email: version.email,
      fechaNacimiento: version.fechaNacimiento,
      nroCredencial: version.nroCredencial,
      sexo: version.sexo,
      aceptaRecordatoriosWhatsapp: version.aceptaRecordatoriosWhatsapp,
      domicilio: version.domicilio,
      domicilioEntrega: version.domicilioEntrega,
    },
    data: {
      nombre: input.nombre,
      apellido: input.apellido,
      cuil: input.cuil,
      dni: input.dni,
      telefono: input.telefono,
      email: input.email,
      fechaNacimiento: input.fechaNacimiento,
      nroCredencial: input.nroCredencial,
      sexo: input.sexo,
      aceptaRecordatoriosWhatsapp: input.aceptaRecordatoriosWhatsapp,
      domicilio: input.domicilio,
      domicilioEntrega: input.domicilioEntrega,
    },
  });
  return result.count === 1;
}

export interface CambiarBajaPacienteInput {
  tenantId: string;
  id: string;
  fechaBaja: Date | null;
  motivoBaja: string | null;
}

export async function cambiarBajaPaciente(tx: Prisma.TransactionClient, input: CambiarBajaPacienteInput): Promise<void> {
  await tx.paciente.update({
    where: { id: input.id, tenantId: input.tenantId },
    data: { fechaBaja: input.fechaBaja, motivoBaja: input.motivoBaja },
  });
}
