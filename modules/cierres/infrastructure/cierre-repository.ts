import type { Prisma } from "@/generated/prisma/client";

export interface DesignacionVigenteRow {
  id: string;
  matricula: string;
}

export async function getDesignacionVigenteEnFecha(
  tx: Prisma.TransactionClient,
  tenantId: string,
  usuarioId: string,
  fecha: string,
): Promise<DesignacionVigenteRow | null> {
  const rows = await tx.$queryRaw<{ id: string; matricula: string }[]>`
    SELECT id, matricula
    FROM fsj.designacion_director_tecnico
    WHERE tenant_id = ${tenantId}::uuid
      AND usuario_id = ${usuarioId}::uuid
      AND vigente_desde <= ${fecha}::date
      AND (vigente_hasta IS NULL OR vigente_hasta >= ${fecha}::date)
    ORDER BY vigente_desde DESC
    LIMIT 1
  `;
  return rows[0] ?? null;
}

export interface FirmarCierreDbInput {
  tenantId: string;
  fecha: string;
  directorTecnicoId: string;
  designacionId: string;
  motivoDemora: string | null;
  motivoDemoraDetalle: string | null;
}

export interface CierreFirmado {
  id: string;
  fecha: string;
  cantidadAsientos: number;
  hashLote: string;
  fueraDeTermino: boolean;
  motivoDemora: string | null;
  fechaFirma: Date;
}

export async function firmarCierreDb(tx: Prisma.TransactionClient, input: FirmarCierreDbInput): Promise<CierreFirmado> {
  const rows = await tx.$queryRaw<
    { id: string; fecha: string; cantidad_asientos: number; hash_lote: string; fuera_de_termino: boolean; motivo_demora: string | null; fecha_firma: Date }[]
  >`
    SELECT id, fecha::text AS fecha, cantidad_asientos, hash_lote, fuera_de_termino, motivo_demora::text AS motivo_demora, fecha_firma
    FROM fsj.cierre_diario_firmar(
      ${input.tenantId}::uuid,
      ${input.fecha}::date,
      ${input.directorTecnicoId}::uuid,
      ${input.designacionId}::uuid,
      ${input.motivoDemora},
      ${input.motivoDemoraDetalle}
    )
  `;
  const row = rows[0];
  if (!row) throw new Error("firmarCierreDb: fsj.cierre_diario_firmar returned no row");
  return {
    id: row.id,
    fecha: row.fecha,
    cantidadAsientos: row.cantidad_asientos,
    hashLote: row.hash_lote,
    fueraDeTermino: row.fuera_de_termino,
    motivoDemora: row.motivo_demora,
    fechaFirma: row.fecha_firma,
  };
}

// INV-L26: must match the set fsj.cierre_diario_firmar fixes (unfixed libros with any asiento on or before fecha).

export interface LibroPorFijarNumeracion {
  libroId: string;
  tipo: "RECETARIO" | "PSICOTROPICO" | "ESTUPEFACIENTE";
  numeroInicial: string;
}

/**
 * `bloquear` takes the cierre's advisory lock first (re-entrant with `fsj.cierre_diario_firmar` and
 * `fsj.libro_configurar_numeracion`), so the confirmed numbers cannot change before signing.
 */
export async function listLibrosPorFijarNumeracion(
  tx: Prisma.TransactionClient,
  tenantId: string,
  fecha: string,
  opciones: { bloquear: boolean },
): Promise<LibroPorFijarNumeracion[]> {
  if (opciones.bloquear) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId}::uuid::text))`;
  }
  return tx.$queryRaw<LibroPorFijarNumeracion[]>`
    SELECT l.id::text AS "libroId", l.tipo::text AS tipo, l.numero_inicial::text AS "numeroInicial"
    FROM fsj.libro_rubricado l
    WHERE l.tenant_id = ${tenantId}::uuid
      AND l.numeracion_fijada_cierre_id IS NULL
      AND (
        EXISTS (SELECT 1 FROM fsj.asiento_recetario a WHERE a.tenant_id = l.tenant_id AND a.libro_id = l.id AND a.fecha_asiento <= ${fecha}::date)
        OR EXISTS (SELECT 1 FROM fsj.asiento_contralor a WHERE a.tenant_id = l.tenant_id AND a.libro_id = l.id AND a.fecha_asiento <= ${fecha}::date)
      )
    ORDER BY l.tipo
  `;
}

// fsj_app only has column-grant UPDATE(fecha_impresion, impreso_por_id), and the DB C04 trigger freezes them once set;
// the `fechaImpresion: null` filter below is only an app-level pre-check.

export async function getPrimerCierreSinImprimir(tx: Prisma.TransactionClient, tenantId: string): Promise<{ id: string; fecha: string } | null> {
  const row = await tx.cierreDiario.findFirst({ where: { tenantId, fechaImpresion: null }, orderBy: { fecha: "asc" }, select: { id: true, fecha: true } });
  return row ? { id: row.id, fecha: row.fecha.toISOString().slice(0, 10) } : null;
}

export async function getFechaCierre(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<string | null> {
  const row = await tx.cierreDiario.findUnique({ where: { id, tenantId }, select: { fecha: true } });
  return row ? row.fecha.toISOString().slice(0, 10) : null;
}

export async function marcarCierreImpreso(tx: Prisma.TransactionClient, tenantId: string, id: string, impresoPorId: string): Promise<boolean> {
  const result = await tx.cierreDiario.updateMany({
    where: { id, tenantId, fechaImpresion: null },
    data: { fechaImpresion: new Date(), impresoPorId },
  });
  return result.count > 0;
}
