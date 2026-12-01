import type { Prisma } from "@/generated/prisma/client";
import type { UnidadParaCordura } from "../domain/receta";

export async function jornadaActualTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const rows = await tx.$queryRaw<{ jornada: string }[]>`
    SELECT fsj.jornada_actual(${tenantId}::uuid)::text AS jornada
  `;
  if (!rows[0]) throw new Error(`jornadaActualTenant: no row for tenant ${tenantId}`);
  return rows[0].jornada;
}

export interface PacienteRef {
  id: string;
  nombre: string;
  apellido: string;
  fechaBaja: Date | null;
}

export async function getPacienteRefParaReceta(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<PacienteRef | null> {
  return tx.paciente.findUnique({ where: { id, tenantId }, select: { id: true, nombre: true, apellido: true, fechaBaja: true } });
}

export interface MedicoRef {
  id: string;
  nombre: string;
  apellido: string;
  matricula: string;
  fechaBaja: Date | null;
}

export async function getMedicoRefParaReceta(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<MedicoRef | null> {
  return tx.medico.findUnique({
    where: { id, tenantId },
    select: { id: true, nombre: true, apellido: true, matricula: true, fechaBaja: true },
  });
}

export interface DrogasDeReceta {
  invalidas: string[];
  /** Vigente ids with clase DROGA (server sets `es_principio_activo`, never the client). */
  principiosActivos: ReadonlySet<string>;
  /** Names of vigente MATERIAL rows (never prescribed). */
  materiales: string[];
  /** `%` concentrations are stored in each droga's base unit. */
  unidadesBase: ReadonlyMap<string, string>;
  drogasUi: ReadonlyMap<string, { nombre: string; seDosificaEnUi: boolean }>;
}

export async function clasificarDrogasDeReceta(tx: Prisma.TransactionClient, tenantId: string, drogaIds: string[]): Promise<DrogasDeReceta> {
  if (drogaIds.length === 0) return { invalidas: [], principiosActivos: new Set(), materiales: [], unidadesBase: new Map(), drogasUi: new Map() };
  const unicos = Array.from(new Set(drogaIds));
  const vigentes = await tx.droga.findMany({
    where: { tenantId, id: { in: unicos }, fechaBaja: null },
    select: { id: true, nombre: true, clase: true, unidadBaseId: true, seDosificaEnUi: true },
  });
  const vigentesSet = new Set(vigentes.map((d) => d.id));
  return {
    invalidas: unicos.filter((id) => !vigentesSet.has(id)),
    principiosActivos: new Set(vigentes.filter((d) => d.clase === "DROGA").map((d) => d.id)),
    materiales: vigentes.filter((d) => d.clase === "MATERIAL").map((d) => d.nombre),
    unidadesBase: new Map(vigentes.map((d) => [d.id, d.unidadBaseId])),
    drogasUi: new Map(vigentes.map((d) => [d.id, { nombre: d.nombre, seDosificaEnUi: d.seDosificaEnUi }])),
  };
}

export async function unidadesInvalidas(tx: Prisma.TransactionClient, unidadIds: string[]): Promise<string[]> {
  if (unidadIds.length === 0) return [];
  const unicos = Array.from(new Set(unidadIds));
  const vigentes = await tx.unidadMedida.findMany({ where: { id: { in: unicos }, fechaBaja: null }, select: { id: true } });
  const vigentesSet = new Set(vigentes.map((u) => u.id));
  return unicos.filter((id) => !vigentesSet.has(id));
}

export async function getMagnitudesDeUnidades(tx: Prisma.TransactionClient, unidadIds: string[]): Promise<Map<string, string>> {
  if (unidadIds.length === 0) return new Map();
  const unidades = await tx.unidadMedida.findMany({ where: { id: { in: [...new Set(unidadIds)] } }, select: { id: true, tipoMagnitud: true } });
  return new Map(unidades.map((u) => [u.id, u.tipoMagnitud]));
}

export async function getUnidadesParaCordura(tx: Prisma.TransactionClient, unidadIds: string[]): Promise<Map<string, UnidadParaCordura>> {
  if (unidadIds.length === 0) return new Map();
  const unidades = await tx.unidadMedida.findMany({
    where: { id: { in: [...new Set(unidadIds)] } },
    select: { id: true, tipoMagnitud: true, factorABase: true, simbolo: true },
  });
  return new Map(unidades.map((u) => [u.id, { tipoMagnitud: u.tipoMagnitud, factorABase: u.factorABase.toString(), simbolo: u.simbolo }]));
}

/** Includes drogas/unidades given de baja so historical audit summaries still resolve. */
export async function getNombresParaResumen(
  tx: Prisma.TransactionClient,
  tenantId: string,
  drogaIds: string[],
  unidadIds: string[],
): Promise<{ drogas: Map<string, string>; unidades: Map<string, string> }> {
  const drogas = drogaIds.length === 0 ? [] : await tx.droga.findMany({ where: { tenantId, id: { in: [...new Set(drogaIds)] } }, select: { id: true, nombre: true } });
  const unidades = unidadIds.length === 0 ? [] : await tx.unidadMedida.findMany({ where: { id: { in: [...new Set(unidadIds)] } }, select: { id: true, simbolo: true } });
  return { drogas: new Map(drogas.map((d) => [d.id, d.nombre])), unidades: new Map(unidades.map((u) => [u.id, u.simbolo])) };
}
