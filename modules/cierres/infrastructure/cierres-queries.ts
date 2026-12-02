import type { Prisma } from "@/generated/prisma/client";
import { resolverEstadoVisualAsiento, etiquetaEstadoVisual } from "@/modules/libro/domain/estado-visual";

export interface CierreListItem {
  id: string;
  fecha: string;
  directorTecnicoNombre: string;
  directorTecnicoApellido: string;
  matriculaDt: string;
  cantidadAsientos: number;
  fueraDeTermino: boolean;
  fechaFirma: Date;
  fechaImpresion: Date | null;
}

export interface ListCierresFilter {
  tenantId: string;
  fechaDesde?: string;
  fechaHasta?: string;
  page: number;
  pageSize: number;
}

export async function listCierres(tx: Prisma.TransactionClient, filter: ListCierresFilter): Promise<{ items: CierreListItem[]; total: number }> {
  const where: Prisma.CierreDiarioWhereInput = { tenantId: filter.tenantId };
  if (filter.fechaDesde || filter.fechaHasta) {
    where.fecha = {
      ...(filter.fechaDesde ? { gte: new Date(filter.fechaDesde) } : {}),
      ...(filter.fechaHasta ? { lte: new Date(filter.fechaHasta) } : {}),
    };
  }
  const skip = (filter.page - 1) * filter.pageSize;

  const total = await tx.cierreDiario.count({ where });
  const rows = await tx.cierreDiario.findMany({
    where,
    orderBy: [{ fecha: "desc" }],
    skip,
    take: filter.pageSize,
    select: {
      id: true,
      fecha: true,
      matriculaDt: true,
      cantidadAsientos: true,
      fueraDeTermino: true,
      fechaFirma: true,
      fechaImpresion: true,
      directorTecnico: { select: { nombre: true, apellido: true } },
    },
  });

  return {
    total,
    items: rows.map((r) => ({
      id: r.id,
      fecha: r.fecha.toISOString().slice(0, 10),
      directorTecnicoNombre: r.directorTecnico.nombre,
      directorTecnicoApellido: r.directorTecnico.apellido,
      matriculaDt: r.matriculaDt,
      cantidadAsientos: r.cantidadAsientos,
      fueraDeTermino: r.fueraDeTermino,
      fechaFirma: r.fechaFirma,
      fechaImpresion: r.fechaImpresion,
    })),
  };
}

export interface AsientoRecetarioComprobante {
  numeroCorrelativo: string;
  pacienteTexto: string;
  medicoTexto: string;
  formulaTexto: string;
  anulado: boolean;
  lotes: string[];
  estadoVisual: string;
}

export interface AsientoContralorComprobante {
  numeroCorrelativo: string;
  tipoLibro: string;
  drogaDescripcion: string;
  tipoMovimiento: string;
  cantidad: string;
  saldoPosterior: string;
}

export interface CierreDetalle {
  id: string;
  tenantId: string;
  fecha: string;
  directorTecnicoNombre: string;
  directorTecnicoApellido: string;
  matriculaDt: string;
  cantidadAsientos: number;
  hashLote: string;
  selloTiempo: Date;
  mecanismoFirma: string;
  fechaFirma: Date;
  fueraDeTermino: boolean;
  motivoDemora: string | null;
  motivoDemoraDetalle: string | null;
  fechaImpresion: Date | null;
  asientosRecetario: AsientoRecetarioComprobante[];
  asientosContralor: AsientoContralorComprobante[];
}

/**
 * Display-only (not hashed): lotes of controlled drogas (PSICOTROPICO/ESTUPEFACIENTE) used by each asiento's
 * preparaciones (including RECTIFICATIVO via its original asiento).
 */
async function lotesPorAsiento(tx: Prisma.TransactionClient, tenantId: string, fecha: string): Promise<Map<string, string[]>> {
  const rows = await tx.$queryRaw<{ asiento_id: string; droga: string; lotes: string }[]>`
    SELECT x.asiento_id::text AS asiento_id, d.nombre::text AS droga, string_agg(DISTINCT p.lote, ', ' ORDER BY p.lote) AS lotes
    FROM (
      SELECT a.id AS asiento_id, COALESCE(a.preparacion_id, o.preparacion_id) AS preparacion_id
      FROM fsj.asiento_recetario a
      LEFT JOIN fsj.asiento_recetario o ON o.tenant_id = a.tenant_id AND o.id = a.asiento_original_id
      WHERE a.tenant_id = ${tenantId}::uuid AND a.fecha_asiento = ${fecha}::date
      UNION ALL
      SELECT a.id, ap.preparacion_id
      FROM fsj.asiento_recetario a
      JOIN fsj.asiento_preparacion ap ON ap.tenant_id = a.tenant_id AND ap.asiento_recetario_id = COALESCE(a.asiento_original_id, a.id)
      WHERE a.tenant_id = ${tenantId}::uuid AND a.fecha_asiento = ${fecha}::date
    ) x
    JOIN fsj.movimiento_stock m ON m.tenant_id = ${tenantId}::uuid AND m.preparacion_id = x.preparacion_id AND m.tipo = 'EGRESO_PREPARACION'
    JOIN fsj.partida p ON p.tenant_id = ${tenantId}::uuid AND p.id = m.partida_id
    JOIN fsj.droga d ON d.tenant_id = ${tenantId}::uuid AND d.id = p.droga_id AND d.tipo_control IN ('PSICOTROPICO', 'ESTUPEFACIENTE')
    GROUP BY x.asiento_id, d.nombre
    ORDER BY x.asiento_id, d.nombre
  `;
  const porAsiento = new Map<string, string[]>();
  for (const row of rows) {
    const lineas = porAsiento.get(row.asiento_id) ?? [];
    lineas.push(`${row.droga}: ${row.lotes}`);
    porAsiento.set(row.asiento_id, lineas);
  }
  return porAsiento;
}

export async function getCierreDetalle(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<CierreDetalle | null> {
  const cierre = await tx.cierreDiario.findUnique({
    where: { id, tenantId },
    select: {
      id: true,
      tenantId: true,
      fecha: true,
      matriculaDt: true,
      cantidadAsientos: true,
      hashLote: true,
      selloTiempo: true,
      mecanismoFirma: true,
      fechaFirma: true,
      fueraDeTermino: true,
      motivoDemora: true,
      motivoDemoraDetalle: true,
      fechaImpresion: true,
      directorTecnico: { select: { nombre: true, apellido: true } },
      asientosContralor: {
        orderBy: [{ libroId: "asc" }, { numeroCorrelativo: "asc" }],
        select: {
          numeroCorrelativo: true,
          tipoMovimiento: true,
          drogaDescripcion: true,
          cantidad: true,
          saldoPosterior: true,
          libro: { select: { tipo: true } },
        },
      },
    },
  });
  if (!cierre) return null;

  // Sheet lists all asientos of the jornada (not only VIGENTE ones attached to the cierre): ANULADO ones are printed
  // as "SI" (openspec/specs/libro-recetario-y-contralor/spec.md, "Impresión"; INV-L02 forbids annulling after firma).
  const asientosRecetario = await tx.asientoRecetario.findMany({
    where: { tenantId, fechaAsiento: cierre.fecha },
    orderBy: { numeroCorrelativo: "asc" },
    select: {
      id: true,
      numeroCorrelativo: true,
      pacienteTexto: true,
      medicoTexto: true,
      formulaTexto: true,
      estado: true,
      anulacion: {
        select: {
          motivo: true,
          anuladoEn: true,
          anuladoPor: { select: { nombre: true, apellido: true } },
          autorizadoPor: { select: { nombre: true, apellido: true } },
        },
      },
      rectificativos: { select: { numeroCorrelativo: true }, take: 1 },
    },
  });
  const lotes = await lotesPorAsiento(tx, tenantId, cierre.fecha.toISOString().slice(0, 10));

  return {
    id: cierre.id,
    tenantId: cierre.tenantId,
    fecha: cierre.fecha.toISOString().slice(0, 10),
    directorTecnicoNombre: cierre.directorTecnico.nombre,
    directorTecnicoApellido: cierre.directorTecnico.apellido,
    matriculaDt: cierre.matriculaDt,
    cantidadAsientos: cierre.cantidadAsientos,
    hashLote: cierre.hashLote,
    selloTiempo: cierre.selloTiempo,
    mecanismoFirma: cierre.mecanismoFirma,
    fechaFirma: cierre.fechaFirma,
    fueraDeTermino: cierre.fueraDeTermino,
    motivoDemora: cierre.motivoDemora,
    motivoDemoraDetalle: cierre.motivoDemoraDetalle,
    fechaImpresion: cierre.fechaImpresion,
    asientosRecetario: asientosRecetario.map((a) => ({
      numeroCorrelativo: a.numeroCorrelativo.toString(),
      pacienteTexto: a.pacienteTexto,
      medicoTexto: a.medicoTexto,
      formulaTexto: a.formulaTexto,
      anulado: a.estado === "ANULADO",
      lotes: lotes.get(a.id) ?? [],
      estadoVisual: etiquetaEstadoVisual(
        resolverEstadoVisualAsiento({
          estado: a.estado,
          anulacion: a.anulacion
            ? {
                motivo: a.anulacion.motivo,
                anuladoEn: a.anulacion.anuladoEn,
                anuladoPorNombre: `${a.anulacion.anuladoPor.nombre} ${a.anulacion.anuladoPor.apellido}`,
                autorizadoPorNombre: `${a.anulacion.autorizadoPor.nombre} ${a.anulacion.autorizadoPor.apellido}`,
              }
            : null,
          rectificativoNumeroCorrelativo: a.rectificativos[0] ? a.rectificativos[0].numeroCorrelativo.toString() : null,
        }),
      ),
    })),
    asientosContralor: cierre.asientosContralor.map((a) => ({
      numeroCorrelativo: a.numeroCorrelativo.toString(),
      tipoLibro: a.libro.tipo,
      drogaDescripcion: a.drogaDescripcion,
      tipoMovimiento: a.tipoMovimiento,
      cantidad: a.cantidad.toString(),
      saldoPosterior: a.saldoPosterior.toString(),
    })),
  };
}
