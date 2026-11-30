import { Prisma } from "@/generated/prisma/client";
import type { EstadoUsuario } from "@/generated/prisma/enums";
import { resolverEstadoVisualAsiento, etiquetaEstadoVisual } from "@/modules/libro/domain/estado-visual";
import type { EstadoVisualAsiento } from "@/modules/libro/domain/estado-visual";

export async function jornadaActualTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const rows = await tx.$queryRaw<{ jornada: string }[]>`
    SELECT fsj.jornada_actual(${tenantId}::uuid)::text AS jornada
  `;
  if (!rows[0]) throw new Error(`jornadaActualTenant: no row for tenant ${tenantId}`);
  return rows[0].jornada;
}

/** Defaults to 0 (only the day after is on time), mirroring `fsj.cierre_diario_calcular_fuera_de_termino`'s `COALESCE`. */
export async function getPlazoFirmaDias(tx: Prisma.TransactionClient, tenantId: string): Promise<number> {
  const row = await tx.parametro.findUnique({
    where: { tenantId_clave: { tenantId, clave: "plazo_firma_dias" } },
    select: { valor: true },
  });
  if (!row) return 0;
  const parsed = Number.parseInt(row.valor, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export interface TenantDatosComprobante {
  razonSocial: string;
  nombreFantasia: string | null;
  matriculaFarmacia: string | null;
  domicilio: string | null;
  cuit: string;
}

export async function getTenantDatosComprobante(tx: Prisma.TransactionClient, tenantId: string): Promise<TenantDatosComprobante> {
  return tx.tenant.findUniqueOrThrow({
    where: { id: tenantId },
    select: { razonSocial: true, nombreFantasia: true, matriculaFarmacia: true, domicilio: true, cuit: true },
  });
}

export interface JornadaPendienteRow {
  fecha: string;
  cantidadRecetario: number;
  cantidadContralor: number;
}

export async function listJornadasPendientes(tx: Prisma.TransactionClient, tenantId: string): Promise<JornadaPendienteRow[]> {
  const rows = await tx.$queryRaw<{ fecha: string; cantidad_recetario: number; cantidad_contralor: number }[]>`
    SELECT fecha::text AS fecha, sum(cantidad_recetario)::int AS cantidad_recetario, sum(cantidad_contralor)::int AS cantidad_contralor
    FROM (
      SELECT fecha_asiento AS fecha, count(*)::int AS cantidad_recetario, 0::int AS cantidad_contralor
      FROM fsj.asiento_recetario
      WHERE tenant_id = ${tenantId}::uuid AND estado = 'VIGENTE' AND cierre_diario_id IS NULL
      GROUP BY fecha_asiento
      UNION ALL
      SELECT fecha_asiento AS fecha, 0::int AS cantidad_recetario, count(*)::int AS cantidad_contralor
      FROM fsj.asiento_contralor
      WHERE tenant_id = ${tenantId}::uuid AND estado = 'VIGENTE' AND cierre_diario_id IS NULL
      GROUP BY fecha_asiento
    ) x
    WHERE fecha < fsj.jornada_actual(${tenantId}::uuid)
    GROUP BY fecha
    ORDER BY fecha ASC
  `;
  return rows.map((r) => ({ fecha: r.fecha, cantidadRecetario: r.cantidad_recetario, cantidadContralor: r.cantidad_contralor }));
}

/** Uses `UNION` (not `UNION ALL`) to deduplicate fechas that have both unsigned recetario and contralor asientos. */
export async function getResumenPendientes(tx: Prisma.TransactionClient, tenantId: string): Promise<{ cantidad: number; masAntiguaFecha: string | null }> {
  const rows = await tx.$queryRaw<{ cantidad: number; mas_antigua: string | null }[]>`
    SELECT count(*)::int AS cantidad, min(fecha)::text AS mas_antigua
    FROM (
      SELECT fecha_asiento AS fecha
      FROM fsj.asiento_recetario
      WHERE tenant_id = ${tenantId}::uuid AND estado = 'VIGENTE' AND cierre_diario_id IS NULL
      UNION
      SELECT fecha_asiento AS fecha
      FROM fsj.asiento_contralor
      WHERE tenant_id = ${tenantId}::uuid AND estado = 'VIGENTE' AND cierre_diario_id IS NULL
    ) x
    WHERE fecha < fsj.jornada_actual(${tenantId}::uuid)
  `;
  const row = rows[0];
  return { cantidad: row?.cantidad ?? 0, masAntiguaFecha: row?.mas_antigua ?? null };
}

/** Lists all estados (including ANULADO) so the DT reviews everything that happened that day, even though firma only attaches VIGENTE ones. */
export interface AsientoJornadaItem {
  id: string;
  numeroCorrelativo: string;
  esRectificativo: boolean;
  asientoOriginalNumeroCorrelativo: string | null;
  pacienteTexto: string;
  medicoTexto: string;
  formulaTexto: string;
  estadoVisual: EstadoVisualAsiento;
}

export interface ListAsientosJornadaFilter {
  tenantId: string;
  fecha: string;
  page: number;
  pageSize: number;
}

export async function listAsientosJornada(tx: Prisma.TransactionClient, filter: ListAsientosJornadaFilter): Promise<{ items: AsientoJornadaItem[]; total: number }> {
  const where: Prisma.AsientoRecetarioWhereInput = { tenantId: filter.tenantId, fechaAsiento: new Date(filter.fecha) };

  const total = await tx.asientoRecetario.count({ where });
  const rows = await tx.asientoRecetario.findMany({
    where,
    orderBy: { numeroCorrelativo: "asc" },
    skip: (filter.page - 1) * filter.pageSize,
    take: filter.pageSize,
    select: {
      id: true,
      numeroCorrelativo: true,
      origen: true,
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
      asientoOriginal: { select: { numeroCorrelativo: true } },
    },
  });

  return {
    total,
    items: rows.map((a) => ({
      id: a.id,
      numeroCorrelativo: a.numeroCorrelativo.toString(),
      esRectificativo: a.origen === "RECTIFICATIVO",
      asientoOriginalNumeroCorrelativo: a.asientoOriginal ? a.asientoOriginal.numeroCorrelativo.toString() : null,
      pacienteTexto: a.pacienteTexto,
      medicoTexto: a.medicoTexto,
      formulaTexto: a.formulaTexto,
      estadoVisual: resolverEstadoVisualAsiento({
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
    })),
  };
}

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

export interface UsuarioParaPasswordFirma {
  passwordHash: string | null;
  estado: EstadoUsuario;
  intentosFallidos: number;
  bloqueadoHasta: Date | null;
}

export async function cargarUsuarioParaPasswordFirma(tx: Prisma.TransactionClient, usuarioId: string): Promise<UsuarioParaPasswordFirma | null> {
  return tx.usuario.findUnique({
    where: { id: usuarioId },
    select: { passwordHash: true, estado: true, intentosFallidos: true, bloqueadoHasta: true },
  });
}

export interface PoliticaBloqueo {
  maxIntentos: number;
  bloqueadoHasta: Date;
}

export async function registrarFallaPasswordFirma(tx: Prisma.TransactionClient, usuarioId: string, politica: PoliticaBloqueo): Promise<number> {
  const rows = await tx.$queryRaw<{ intentos_fallidos: number }[]>`
    UPDATE fsj.usuario
    SET intentos_fallidos = intentos_fallidos + 1,
        bloqueado_hasta = CASE WHEN intentos_fallidos + 1 >= ${politica.maxIntentos} THEN ${politica.bloqueadoHasta}::timestamptz ELSE NULL END
    WHERE id = ${usuarioId}::uuid
    RETURNING intentos_fallidos
  `;
  return rows[0]?.intentos_fallidos ?? 0;
}

export async function registrarExitoPasswordFirma(tx: Prisma.TransactionClient, usuarioId: string, now: Date): Promise<void> {
  await tx.usuario.update({ where: { id: usuarioId }, data: { intentosFallidos: 0, bloqueadoHasta: null, ultimoAcceso: now } });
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

export interface CumplimientoItem {
  fecha: string;
  fechaFirma: Date;
  /**
   * Computed in SQL using `tenant.zona_horaria` (not JS `jornadaDe`, which defaults to `America/Argentina/Mendoza`)
   * so it matches `fsj.cierre_diario_calcular_fuera_de_termino` for any tenant time zone.
   */
  demoraDias: number;
  fueraDeTermino: boolean;
  motivoDemora: string | null;
  motivoDemoraDetalle: string | null;
  directorTecnicoNombre: string;
  directorTecnicoApellido: string;
}

export interface ReporteCumplimientoFilter {
  tenantId: string;
  fechaDesde?: string;
  fechaHasta?: string;
}

function cumplimientoWhere(filter: ReporteCumplimientoFilter): Prisma.Sql {
  return Prisma.sql`
    cd.tenant_id = ${filter.tenantId}::uuid
      AND (${filter.fechaDesde ?? null}::date IS NULL OR cd.fecha >= ${filter.fechaDesde ?? null}::date)
      AND (${filter.fechaHasta ?? null}::date IS NULL OR cd.fecha <= ${filter.fechaHasta ?? null}::date)
  `;
}

export async function listCumplimiento(tx: Prisma.TransactionClient, filter: ReporteCumplimientoFilter): Promise<CumplimientoItem[]> {
  return queryCumplimiento(tx, filter, Prisma.empty);
}

export interface CumplimientoPaginado {
  items: CumplimientoItem[];
  total: number;
  /** Total `fueraDeTermino` across all matching rows, not only the current page. */
  fueraDeTermino: number;
}

export async function listCumplimientoPaginado(
  tx: Prisma.TransactionClient,
  filter: ReporteCumplimientoFilter & { page: number; pageSize: number },
): Promise<CumplimientoPaginado> {
  const [conteo] = await tx.$queryRaw<{ total: number; fuera_de_termino: number }[]>`
    SELECT count(*)::int AS total, (count(*) FILTER (WHERE cd.fuera_de_termino))::int AS fuera_de_termino
    FROM fsj.cierre_diario cd
    WHERE ${cumplimientoWhere(filter)}
  `;
  const offset = (filter.page - 1) * filter.pageSize;
  const items = await queryCumplimiento(tx, filter, Prisma.sql`LIMIT ${filter.pageSize} OFFSET ${offset}`);
  return { items, total: conteo?.total ?? 0, fueraDeTermino: conteo?.fuera_de_termino ?? 0 };
}

async function queryCumplimiento(tx: Prisma.TransactionClient, filter: ReporteCumplimientoFilter, limite: Prisma.Sql): Promise<CumplimientoItem[]> {
  const rows = await tx.$queryRaw<
    {
      fecha: string;
      fecha_firma: Date;
      demora_dias: number;
      fuera_de_termino: boolean;
      motivo_demora: string | null;
      motivo_demora_detalle: string | null;
      director_tecnico_nombre: string;
      director_tecnico_apellido: string;
    }[]
  >`
    SELECT
      cd.fecha::text AS fecha,
      cd.fecha_firma AS fecha_firma,
      (fsj.jornada_de(cd.fecha_firma, t.zona_horaria) - cd.fecha)::int AS demora_dias,
      cd.fuera_de_termino AS fuera_de_termino,
      cd.motivo_demora::text AS motivo_demora,
      cd.motivo_demora_detalle AS motivo_demora_detalle,
      u.nombre AS director_tecnico_nombre,
      u.apellido AS director_tecnico_apellido
    FROM fsj.cierre_diario cd
    JOIN fsj.tenant t ON t.id = cd.tenant_id
    JOIN fsj.usuario u ON u.id = cd.director_tecnico_id
    WHERE ${cumplimientoWhere(filter)}
    ORDER BY cd.fecha ASC
    ${limite}
  `;
  return rows.map((r) => ({
    fecha: r.fecha,
    fechaFirma: r.fecha_firma,
    demoraDias: r.demora_dias,
    fueraDeTermino: r.fuera_de_termino,
    motivoDemora: r.motivo_demora,
    motivoDemoraDetalle: r.motivo_demora_detalle,
    directorTecnicoNombre: r.director_tecnico_nombre,
    directorTecnicoApellido: r.director_tecnico_apellido,
  }));
}
