import type { Prisma } from "@/generated/prisma/client";
import { buscarPersonasPorNombre } from "@/shared/db/busqueda-persona";
import type { JurisdiccionMatricula } from "../domain/medico";

export interface ListMedicosFilter {
  tenantId: string;
  search?: string;
  soloVigentes?: boolean;
  page: number;
  pageSize: number;
}

export interface MedicoListItem {
  id: string;
  nombre: string;
  apellido: string;
  matricula: string;
  matriculaJurisdiccion: JurisdiccionMatricula;
  especialidad: string | null;
  fechaBaja: Date | null;
  motivoBaja: string | null;
}

export interface ListMedicosResult {
  items: MedicoListItem[];
  total: number;
  page: number;
  pageSize: number;
}

async function buildWhere(tx: Prisma.TransactionClient, filter: ListMedicosFilter): Promise<Prisma.MedicoWhereInput> {
  const where: Prisma.MedicoWhereInput = { tenantId: filter.tenantId };

  if (filter.search && filter.search.trim().length > 0) {
    const term = filter.search.trim();
    const porNombre = await buscarPersonasPorNombre(tx, "medico", filter.tenantId, term);
    where.OR = [{ id: { in: porNombre } }, { matricula: { contains: term, mode: "insensitive" } }];
  }
  if (filter.soloVigentes === true) where.fechaBaja = null;
  else if (filter.soloVigentes === false) where.fechaBaja = { not: null };

  return where;
}

export async function listMedicos(tx: Prisma.TransactionClient, filter: ListMedicosFilter): Promise<ListMedicosResult> {
  const where = await buildWhere(tx, filter);
  const skip = (filter.page - 1) * filter.pageSize;

  const total = await tx.medico.count({ where });
  const rows = await tx.medico.findMany({
    where,
    orderBy: [{ apellido: "asc" }, { nombre: "asc" }],
    skip,
    take: filter.pageSize,
    select: { id: true, nombre: true, apellido: true, matricula: true, matriculaJurisdiccion: true, especialidad: true, fechaBaja: true, motivoBaja: true },
  });

  return { items: rows, total, page: filter.page, pageSize: filter.pageSize };
}

export interface MedicoParaAccion {
  id: string;
  nombre: string;
  apellido: string;
  matricula: string;
  matriculaJurisdiccion: JurisdiccionMatricula;
  especialidad: string | null;
  telefono: string | null;
  direccionRegistrada: string | null;
  email: string | null;
  fechaBaja: Date | null;
  motivoBaja: string | null;
}

const SELECT_PARA_ACCION = {
  id: true,
  nombre: true,
  apellido: true,
  matricula: true,
  matriculaJurisdiccion: true,
  especialidad: true,
  telefono: true,
  direccionRegistrada: true,
  email: true,
  fechaBaja: true,
  motivoBaja: true,
} as const;

export async function getMedicoParaAccion(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<MedicoParaAccion | null> {
  return tx.medico.findUnique({ where: { id, tenantId }, select: SELECT_PARA_ACCION });
}

/** Locks row with `SELECT ... FOR UPDATE` before reading state so concurrent edits/bajas serialize. */
export async function lockMedicoParaAccion(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.medico WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE
  `;
  return rows.length === 1;
}

/** Mirrors partial unique index `uq_medico_matricula_vigente` (`(tenant_id, matricula_jurisdiccion, matricula) WHERE fecha_baja IS NULL`). */
export async function existeMatriculaVigente(
  tx: Prisma.TransactionClient,
  tenantId: string,
  matriculaJurisdiccion: JurisdiccionMatricula,
  matricula: string,
  excludeId?: string,
): Promise<boolean> {
  const row = await tx.medico.findFirst({
    where: { tenantId, matriculaJurisdiccion, matricula, fechaBaja: null, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { id: true },
  });
  return row !== null;
}

export interface NuevoMedicoInput {
  tenantId: string;
  nombre: string;
  apellido: string;
  matricula: string;
  matriculaJurisdiccion: JurisdiccionMatricula;
  especialidad?: string | null;
  telefono?: string | null;
  direccionRegistrada?: string | null;
  email?: string | null;
}

export async function insertMedico(tx: Prisma.TransactionClient, input: NuevoMedicoInput): Promise<{ id: string }> {
  return tx.medico.create({
    data: {
      tenantId: input.tenantId,
      nombre: input.nombre,
      apellido: input.apellido,
      matricula: input.matricula,
      matriculaJurisdiccion: input.matriculaJurisdiccion,
      especialidad: input.especialidad ?? null,
      telefono: input.telefono ?? null,
      direccionRegistrada: input.direccionRegistrada ?? null,
      email: input.email ?? null,
    },
    select: { id: true },
  });
}

export interface EditarMedicoInput {
  id: string;
  nombre: string;
  apellido: string;
  matricula: string;
  matriculaJurisdiccion: JurisdiccionMatricula;
  especialidad: string | null;
  telefono: string | null;
  direccionRegistrada: string | null;
  email: string | null;
}

export interface EditarMedicoVersion {
  nombre: string;
  apellido: string;
  matricula: string;
  matriculaJurisdiccion: JurisdiccionMatricula;
  especialidad: string | null;
  telefono: string | null;
  direccionRegistrada: string | null;
  email: string | null;
}

export async function updateMedicoDatos(
  tx: Prisma.TransactionClient,
  tenantId: string,
  input: EditarMedicoInput,
  version: EditarMedicoVersion,
): Promise<boolean> {
  const result = await tx.medico.updateMany({
    where: {
      id: input.id,
      tenantId,
      nombre: version.nombre,
      apellido: version.apellido,
      matricula: version.matricula,
      matriculaJurisdiccion: version.matriculaJurisdiccion,
      especialidad: version.especialidad,
      telefono: version.telefono,
      direccionRegistrada: version.direccionRegistrada,
      email: version.email,
    },
    data: {
      nombre: input.nombre,
      apellido: input.apellido,
      matricula: input.matricula,
      matriculaJurisdiccion: input.matriculaJurisdiccion,
      especialidad: input.especialidad,
      telefono: input.telefono,
      direccionRegistrada: input.direccionRegistrada,
      email: input.email,
    },
  });
  return result.count === 1;
}

export interface CambiarBajaMedicoInput {
  tenantId: string;
  id: string;
  fechaBaja: Date | null;
  motivoBaja: string | null;
}

export async function cambiarBajaMedico(tx: Prisma.TransactionClient, input: CambiarBajaMedicoInput): Promise<void> {
  await tx.medico.update({
    where: { id: input.id, tenantId: input.tenantId },
    data: { fechaBaja: input.fechaBaja, motivoBaja: input.motivoBaja },
  });
}
