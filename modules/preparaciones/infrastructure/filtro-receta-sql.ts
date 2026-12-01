import { buscarPersonasPorNombre } from "@/shared/db/busqueda-persona";
import { Prisma } from "@/generated/prisma/client";
import { rangoDeJornadas } from "@/shared/time/jornada";

export interface FiltroRecetaPreparaciones {
  paciente?: string;
  medico?: string;
  pago?: "pagadas" | "impagas";
  ingresoDesde?: string;
  ingresoHasta?: string;
  prescripcionDesde?: string;
  prescripcionHasta?: string;
}

export interface PersonasDelFiltro {
  pacienteIds?: readonly string[];
  medicoIds?: readonly string[];
}

export async function resolverPersonas(tx: Prisma.TransactionClient, tenantId: string, filter: FiltroRecetaPreparaciones): Promise<PersonasDelFiltro> {
  const paciente = filter.paciente?.trim();
  const medico = filter.medico?.trim();
  return {
    pacienteIds: paciente ? await buscarPersonasPorNombre(tx, "paciente", tenantId, paciente) : [],
    medicoIds: medico ? await buscarPersonasPorNombre(tx, "medico", tenantId, medico) : [],
  };
}

export function condicionesRecetaSql(filter: FiltroRecetaPreparaciones & PersonasDelFiltro): Prisma.Sql {
  const paciente = filter.paciente?.trim() || null;
  const medico = filter.medico?.trim() || null;
  const pacienteIds = filter.pacienteIds && filter.pacienteIds.length > 0 ? [...filter.pacienteIds] : null;
  const medicoIds = filter.medicoIds && filter.medicoIds.length > 0 ? [...filter.medicoIds] : null;
  const pagada = filter.pago ? filter.pago === "pagadas" : null;
  const ingresoDesde = filter.ingresoDesde ?? null;
  const ingresoHasta = filter.ingresoHasta ?? null;
  const prescripcionDesde = filter.prescripcionDesde ?? null;
  const prescripcionHasta = filter.prescripcionHasta ?? null;
  return Prisma.sql`
        AND (
          ${paciente}::text IS NULL
          OR r.paciente_id = ANY(${pacienteIds}::uuid[])
          OR strpos(pa.dni, ${paciente}::text) > 0
          OR strpos(pa.cuil, ${paciente}::text) > 0
        )
        AND (
          ${medico}::text IS NULL
          OR r.medico_id = ANY(${medicoIds}::uuid[])
          OR EXISTS (
            SELECT 1 FROM fsj.medico m
            WHERE m.tenant_id = r.tenant_id AND m.id = r.medico_id AND strpos(lower(m.matricula), lower(${medico}::text)) > 0
          )
        )
        AND (${pagada}::boolean IS NULL OR r.pagada = ${pagada}::boolean)
        AND (${ingresoDesde}::date IS NULL OR fsj.jornada_de(r.fecha_ingreso, tn.zona_horaria) >= ${ingresoDesde}::date)
        AND (${ingresoHasta}::date IS NULL OR fsj.jornada_de(r.fecha_ingreso, tn.zona_horaria) <= ${ingresoHasta}::date)
        AND (${prescripcionDesde}::date IS NULL OR r.fecha_prescripcion >= ${prescripcionDesde}::date)
        AND (${prescripcionHasta}::date IS NULL OR r.fecha_prescripcion <= ${prescripcionHasta}::date)`;
}

export function whereReceta(filter: FiltroRecetaPreparaciones & PersonasDelFiltro & { numeroInterno?: string }, zonaHoraria: string): Prisma.RecetaWhereInput | null {
  const and: Prisma.RecetaWhereInput[] = [];
  if (filter.numeroInterno) and.push({ numeroInterno: BigInt(filter.numeroInterno) });
  const paciente = filter.paciente?.trim();
  if (paciente) {
    and.push({ OR: [{ pacienteId: { in: [...(filter.pacienteIds ?? [])] } }, { paciente: { dni: { contains: paciente } } }, { paciente: { cuil: { contains: paciente } } }] });
  }
  const medico = filter.medico?.trim();
  if (medico) {
    and.push({ OR: [{ medicoId: { in: [...(filter.medicoIds ?? [])] } }, { medico: { matricula: { contains: medico, mode: "insensitive" } } }] });
  }
  if (filter.pago) and.push({ pagada: filter.pago === "pagadas" });
  if (filter.ingresoDesde || filter.ingresoHasta) {
    const { desde, hastaExclusivo } = rangoDeJornadas(filter.ingresoDesde, filter.ingresoHasta, zonaHoraria);
    and.push({ fechaIngreso: { ...(desde ? { gte: desde } : {}), ...(hastaExclusivo ? { lt: hastaExclusivo } : {}) } });
  }
  if (filter.prescripcionDesde || filter.prescripcionHasta) {
    and.push({
      fechaPrescripcion: {
        ...(filter.prescripcionDesde ? { gte: new Date(`${filter.prescripcionDesde}T00:00:00Z`) } : {}),
        ...(filter.prescripcionHasta ? { lte: new Date(`${filter.prescripcionHasta}T00:00:00Z`) } : {}),
      },
    });
  }
  return and.length > 0 ? { AND: and } : null;
}

export async function zonaHorariaTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { zonaHoraria: true } });
  return tenant.zonaHoraria;
}
