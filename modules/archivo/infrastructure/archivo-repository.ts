import type { Prisma } from "@/generated/prisma/client";
import type { EstadoUsuario } from "@/generated/prisma/enums";
import { record as auditRecord } from "@/shared/audit";
import { Prisma as PrismaRuntime, TipoAccion } from "@/generated/prisma/client";
import type { EstadoLoteArchivoValue } from "../domain/lote-archivo";

// Single SQL source of truth for `vencimiento = periodo_hasta + N años` shared by list/detail and the plazo job.
// Postgres `date + make_interval(years => N)` clamps 29 Feb to 28 Feb on non-leap years.

function vencimientoFragment(plazos: { comunAnios: number; controladasAnios: number }): Prisma.Sql {
  return PrismaRuntime.sql`(l.periodo_hasta + make_interval(years => CASE WHEN l.incluye_controladas THEN ${plazos.controladasAnios}::int ELSE ${plazos.comunAnios}::int END))::date`;
}

export interface VencimientoInfo {
  vencimiento: string;
  plazoCumplido: boolean;
}

async function fetchVencimientos(tx: Prisma.TransactionClient, tenantId: string, ids: string[], plazos: { comunAnios: number; controladasAnios: number }): Promise<Map<string, VencimientoInfo>> {
  if (ids.length === 0) return new Map();
  const rows = await tx.$queryRaw<{ id: string; vencimiento: string; plazo_cumplido: boolean }[]>`
    SELECT
      l.id,
      ${vencimientoFragment(plazos)}::text AS vencimiento,
      (${vencimientoFragment(plazos)} <= fsj.jornada_actual(l.tenant_id)) AS plazo_cumplido
    FROM fsj.lote_archivo_recetas l
    WHERE l.tenant_id = ${tenantId}::uuid AND l.id = ANY(${ids}::uuid[])
  `;
  return new Map(rows.map((r) => [r.id, { vencimiento: r.vencimiento, plazoCumplido: r.plazo_cumplido }]));
}

export async function jornadaActualTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const rows = await tx.$queryRaw<{ jornada: string }[]>`
    SELECT fsj.jornada_actual(${tenantId}::uuid)::text AS jornada
  `;
  if (!rows[0]) throw new Error(`jornadaActualTenant: no row for tenant ${tenantId}`);
  return rows[0].jornada;
}

/** Legal retention periods (`plazo_archivo_comun_anios` / `plazo_archivo_controladas_anios`), defaulting to 2/3 years if missing. */
export async function getPlazosArchivo(tx: Prisma.TransactionClient, tenantId: string): Promise<{ comunAnios: number; controladasAnios: number }> {
  const rows = await tx.parametro.findMany({
    where: { tenantId, clave: { in: ["plazo_archivo_comun_anios", "plazo_archivo_controladas_anios"] } },
    select: { clave: true, valor: true },
  });
  const byClave = new Map(rows.map((r) => [r.clave, r.valor]));
  const parseOr = (clave: string, fallback: number): number => {
    const raw = byClave.get(clave);
    if (!raw) return fallback;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed >= 1 ? parsed : fallback;
  };
  return { comunAnios: parseOr("plazo_archivo_comun_anios", 2), controladasAnios: parseOr("plazo_archivo_controladas_anios", 3) };
}

export interface UsuarioParaPasswordDestruccion {
  passwordHash: string | null;
  estado: EstadoUsuario;
  intentosFallidos: number;
  bloqueadoHasta: Date | null;
}

export async function cargarUsuarioParaPasswordDestruccion(tx: Prisma.TransactionClient, usuarioId: string): Promise<UsuarioParaPasswordDestruccion | null> {
  return tx.usuario.findUnique({
    where: { id: usuarioId },
    select: { passwordHash: true, estado: true, intentosFallidos: true, bloqueadoHasta: true },
  });
}

export interface PoliticaBloqueo {
  maxIntentos: number;
  bloqueadoHasta: Date;
}

/** Atomic increment to avoid lost-update races on concurrent failed attempts. */
export async function registrarFallaPasswordDestruccion(tx: Prisma.TransactionClient, usuarioId: string, politica: PoliticaBloqueo): Promise<number> {
  const rows = await tx.$queryRaw<{ intentos_fallidos: number }[]>`
    UPDATE fsj.usuario
    SET intentos_fallidos = intentos_fallidos + 1,
        bloqueado_hasta = CASE WHEN intentos_fallidos + 1 >= ${politica.maxIntentos} THEN ${politica.bloqueadoHasta}::timestamptz ELSE NULL END
    WHERE id = ${usuarioId}::uuid
    RETURNING intentos_fallidos
  `;
  return rows[0]?.intentos_fallidos ?? 0;
}

export async function registrarExitoPasswordDestruccion(tx: Prisma.TransactionClient, usuarioId: string, now: Date): Promise<void> {
  await tx.usuario.update({ where: { id: usuarioId }, data: { intentosFallidos: 0, bloqueadoHasta: null, ultimoAcceso: now } });
}

export interface RecetaElegibleRow {
  id: string;
  numeroInterno: string;
  pacienteNombre: string;
  pacienteApellido: string;
  estado: "ENTREGADA" | "ANULADA" | "RETIRO_VENCIDO";
  origen: "PRESENCIAL" | "DIGITAL_PDF" | "DIGITAL_FOTO";
  fechaIngreso: string;
}

/**
 * Eligible = `ENTREGADA`, `ANULADA`, or `RETIRO_VENCIDO` (`openspec/specs/retiro-vencido/spec.md`), unassigned, in period (`zona_horaria`), excluding `DIGITAL_PDF` (`openspec/specs/importacion-receta-pdf/spec.md`).
 */
export async function listRecetasElegibles(tx: Prisma.TransactionClient, tenantId: string, periodoDesde: string, periodoHasta: string): Promise<RecetaElegibleRow[]> {
  return queryRecetasElegibles(tx, tenantId, periodoDesde, periodoHasta, PrismaRuntime.empty);
}

/** Preview-only paginated read; keep its WHERE in sync with `queryRecetasElegibles`. */
export async function listRecetasElegiblesPagina(
  tx: Prisma.TransactionClient,
  tenantId: string,
  periodoDesde: string,
  periodoHasta: string,
  page: number,
  pageSize: number,
): Promise<{ items: RecetaElegibleRow[]; total: number }> {
  const [conteo] = await tx.$queryRaw<{ total: number }[]>`
    SELECT count(*)::int AS total
    FROM fsj.receta r
    JOIN fsj.tenant t ON t.id = r.tenant_id
    WHERE r.tenant_id = ${tenantId}::uuid
      AND r.estado IN ('ENTREGADA', 'ANULADA', 'RETIRO_VENCIDO')
      AND r.origen <> 'DIGITAL_PDF'
      AND r.lote_archivo_id IS NULL
      AND (r.fecha_ingreso AT TIME ZONE 'UTC' AT TIME ZONE t.zona_horaria)::date BETWEEN ${periodoDesde}::date AND ${periodoHasta}::date
  `;
  const offset = (page - 1) * pageSize;
  const items = await queryRecetasElegibles(tx, tenantId, periodoDesde, periodoHasta, PrismaRuntime.sql`LIMIT ${pageSize} OFFSET ${offset}`);
  return { items, total: conteo?.total ?? 0 };
}

async function queryRecetasElegibles(tx: Prisma.TransactionClient, tenantId: string, periodoDesde: string, periodoHasta: string, limite: Prisma.Sql): Promise<RecetaElegibleRow[]> {
  const rows = await tx.$queryRaw<
    {
      id: string;
      numero_interno: string;
      paciente_nombre: string;
      paciente_apellido: string;
      estado: "ENTREGADA" | "ANULADA" | "RETIRO_VENCIDO";
      origen: "PRESENCIAL" | "DIGITAL_PDF" | "DIGITAL_FOTO";
      fecha_ingreso: string;
    }[]
  >`
    SELECT
      r.id,
      r.numero_interno::text AS numero_interno,
      p.nombre AS paciente_nombre,
      p.apellido AS paciente_apellido,
      r.estado,
      r.origen,
      (r.fecha_ingreso AT TIME ZONE 'UTC' AT TIME ZONE t.zona_horaria)::date::text AS fecha_ingreso
    FROM fsj.receta r
    JOIN fsj.paciente p ON p.tenant_id = r.tenant_id AND p.id = r.paciente_id
    JOIN fsj.tenant t ON t.id = r.tenant_id
    WHERE r.tenant_id = ${tenantId}::uuid
      AND r.estado IN ('ENTREGADA', 'ANULADA', 'RETIRO_VENCIDO')
      AND r.origen <> 'DIGITAL_PDF'
      AND r.lote_archivo_id IS NULL
      AND (r.fecha_ingreso AT TIME ZONE 'UTC' AT TIME ZONE t.zona_horaria)::date BETWEEN ${periodoDesde}::date AND ${periodoHasta}::date
    ORDER BY r.fecha_ingreso ASC, r.id ASC
    ${limite}
  `;
  return rows.map((r) => ({
    id: r.id,
    numeroInterno: r.numero_interno,
    pacienteNombre: r.paciente_nombre,
    pacienteApellido: r.paciente_apellido,
    estado: r.estado,
    origen: r.origen,
    fechaIngreso: r.fecha_ingreso,
  }));
}

/** Computed before lote INSERT so `incluye_controladas` is set prior to `asignarRecetasALote` (`INV-ARC-007`). */
export async function derivarIncluyeControladas(tx: Prisma.TransactionClient, tenantId: string, recetaIds: string[]): Promise<boolean> {
  if (recetaIds.length === 0) return false;
  const rows = await tx.$queryRaw<{ existe: boolean }[]>`
    SELECT EXISTS (
      SELECT 1
      FROM fsj.item_receta ir
      JOIN fsj.componente_item_receta c ON c.tenant_id = ir.tenant_id AND c.item_receta_id = ir.id
      JOIN fsj.droga d ON d.tenant_id = c.tenant_id AND d.id = c.droga_id
      WHERE ir.tenant_id = ${tenantId}::uuid
        AND ir.receta_id = ANY(${recetaIds}::uuid[])
        AND d.es_controlada = true
    ) AS existe
  `;
  return rows[0]?.existe ?? false;
}

/**
 * Locks candidate recetas (`FOR UPDATE`); `INV-ARC-006` trigger is the DB backstop.
 * Only proves rows exist — callers must follow with `recheckRecetasElegibles` to catch concurrent lote assignment.
 */
export async function lockRecetasParaArchivo(tx: Prisma.TransactionClient, tenantId: string, recetaIds: string[]): Promise<number> {
  if (recetaIds.length === 0) return 0;
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.receta WHERE tenant_id = ${tenantId}::uuid AND id = ANY(${recetaIds}::uuid[]) FOR UPDATE
  `;
  return rows.length;
}

/**
 * Re-checks eligibility on already-locked rows: `asignarRecetasALote` (`updateMany` by id) would otherwise silently skip rows reassigned concurrently.
 */
export async function recheckRecetasElegibles(tx: Prisma.TransactionClient, tenantId: string, recetaIds: string[]): Promise<string[]> {
  if (recetaIds.length === 0) return [];
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.receta
    WHERE tenant_id = ${tenantId}::uuid
      AND id = ANY(${recetaIds}::uuid[])
      AND estado IN ('ENTREGADA', 'ANULADA', 'RETIRO_VENCIDO')
      AND origen <> 'DIGITAL_PDF'
      AND lote_archivo_id IS NULL
  `;
  return rows.map((r) => r.id);
}

export interface ConformarLoteInput {
  tenantId: string;
  periodoDesde: string;
  periodoHasta: string;
  ubicacion: string;
  incluyeControladas: boolean;
  registradoPorId: string;
  recetaIds: string[];
}

export interface LoteCreado {
  id: string;
  numero: string;
}

/** Must run before `asignarRecetasALote`: DB trigger `trg_receta_validar_archivo` (`INV-ARC-007`) reads the target lote's `incluye_controladas`. */
export async function insertLote(tx: Prisma.TransactionClient, input: ConformarLoteInput): Promise<LoteCreado> {
  const lote = await tx.loteArchivoRecetas.create({
    data: {
      tenantId: input.tenantId,
      // Placeholder overwritten by BEFORE INSERT trigger fsj.lote_archivo_recetas_asignar_numero().
      numero: BigInt(0),
      periodoDesde: new Date(`${input.periodoDesde}T00:00:00Z`),
      periodoHasta: new Date(`${input.periodoHasta}T00:00:00Z`),
      ubicacion: input.ubicacion,
      incluyeControladas: input.incluyeControladas,
      registradoPorId: input.registradoPorId,
    },
    select: { id: true, numero: true },
  });
  return { id: lote.id, numero: lote.numero.toString() };
}

export async function asignarRecetasALote(tx: Prisma.TransactionClient, tenantId: string, loteId: string, recetaIds: string[]): Promise<void> {
  if (recetaIds.length === 0) return;
  await tx.receta.updateMany({
    where: { tenantId, id: { in: recetaIds } },
    data: { loteArchivoId: loteId },
  });
}

export interface ListLotesFilter {
  tenantId: string;
  estado?: EstadoLoteArchivoValue;
  periodoDesde?: string;
  periodoHasta?: string;
  page: number;
  pageSize: number;
}

export interface LoteRow {
  id: string;
  numero: string;
  periodoDesde: string;
  periodoHasta: string;
  ubicacion: string;
  incluyeControladas: boolean;
  estado: EstadoLoteArchivoValue;
  registradoEn: Date;
  vencimiento: string;
  plazoCumplido: boolean;
}

export async function listLotes(tx: Prisma.TransactionClient, filter: ListLotesFilter): Promise<{ items: LoteRow[]; total: number }> {
  const where: Prisma.LoteArchivoRecetasWhereInput = {
    tenantId: filter.tenantId,
    ...(filter.estado ? { estado: filter.estado } : {}),
    ...(filter.periodoDesde ? { periodoHasta: { gte: new Date(`${filter.periodoDesde}T00:00:00Z`) } } : {}),
    ...(filter.periodoHasta ? { periodoDesde: { lte: new Date(`${filter.periodoHasta}T00:00:00Z`) } } : {}),
  };
  const skip = (filter.page - 1) * filter.pageSize;

  const total = await tx.loteArchivoRecetas.count({ where });
  const rows = await tx.loteArchivoRecetas.findMany({
    where,
    orderBy: [{ numero: "desc" }],
    skip,
    take: filter.pageSize,
    select: { id: true, numero: true, periodoDesde: true, periodoHasta: true, ubicacion: true, incluyeControladas: true, estado: true, registradoEn: true },
  });
  const plazos = await getPlazosArchivo(tx, filter.tenantId);

  const vencimientos = await fetchVencimientos(tx, filter.tenantId, rows.map((r) => r.id), plazos);

  return {
    total,
    items: rows.map((r) => {
      const v = vencimientos.get(r.id);
      if (!v) throw new Error(`listLotes: no vencimiento computed for lote ${r.id}`);
      return {
        id: r.id,
        numero: r.numero.toString(),
        periodoDesde: r.periodoDesde.toISOString().slice(0, 10),
        periodoHasta: r.periodoHasta.toISOString().slice(0, 10),
        ubicacion: r.ubicacion,
        incluyeControladas: r.incluyeControladas,
        estado: r.estado as EstadoLoteArchivoValue,
        registradoEn: r.registradoEn,
        vencimiento: v.vencimiento,
        plazoCumplido: v.plazoCumplido,
      };
    }),
  };
}

export interface LoteDetalle extends LoteRow {
  expedienteAutorizacion: string | null;
  fechaAutorizacion: string | null;
  fechaDestruccion: string | null;
  registradoPorNombre: string;
  registradoPorApellido: string;
  recetas: { id: string; numeroInterno: string; pacienteNombre: string; pacienteApellido: string; estado: string }[];
  totalRecetas: number;
}

export async function getLoteDetalle(
  tx: Prisma.TransactionClient,
  tenantId: string,
  id: string,
  paginaRecetas: { page: number; pageSize: number },
): Promise<LoteDetalle | null> {
  const lote = await tx.loteArchivoRecetas.findUnique({
    where: { id, tenantId },
    select: {
      id: true,
      numero: true,
      periodoDesde: true,
      periodoHasta: true,
      ubicacion: true,
      incluyeControladas: true,
      estado: true,
      registradoEn: true,
      expedienteAutorizacion: true,
      fechaAutorizacion: true,
      fechaDestruccion: true,
      registradoPor: { select: { nombre: true, apellido: true } },
      recetas: {
        select: { id: true, numeroInterno: true, estado: true, paciente: { select: { nombre: true, apellido: true } } },
        orderBy: { numeroInterno: "asc" },
        skip: (paginaRecetas.page - 1) * paginaRecetas.pageSize,
        take: paginaRecetas.pageSize,
      },
      _count: { select: { recetas: true } },
    },
  });
  if (!lote) return null;

  const plazos = await getPlazosArchivo(tx, tenantId);
  const vencimientos = await fetchVencimientos(tx, tenantId, [lote.id], plazos);
  const v = vencimientos.get(lote.id);
  if (!v) throw new Error(`getLoteDetalle: no vencimiento computed for lote ${lote.id}`);

  return {
    id: lote.id,
    numero: lote.numero.toString(),
    periodoDesde: lote.periodoDesde.toISOString().slice(0, 10),
    periodoHasta: lote.periodoHasta.toISOString().slice(0, 10),
    ubicacion: lote.ubicacion,
    incluyeControladas: lote.incluyeControladas,
    estado: lote.estado as EstadoLoteArchivoValue,
    registradoEn: lote.registradoEn,
    vencimiento: v.vencimiento,
    plazoCumplido: v.plazoCumplido,
    expedienteAutorizacion: lote.expedienteAutorizacion,
    fechaAutorizacion: lote.fechaAutorizacion ? lote.fechaAutorizacion.toISOString().slice(0, 10) : null,
    fechaDestruccion: lote.fechaDestruccion ? lote.fechaDestruccion.toISOString().slice(0, 10) : null,
    registradoPorNombre: lote.registradoPor.nombre,
    registradoPorApellido: lote.registradoPor.apellido,
    recetas: lote.recetas.map((r) => ({
      id: r.id,
      numeroInterno: r.numeroInterno.toString(),
      pacienteNombre: r.paciente.nombre,
      pacienteApellido: r.paciente.apellido,
      estado: r.estado,
    })),
    totalRecetas: lote._count.recetas,
  };
}

export interface LoteParaAccion {
  id: string;
  estado: EstadoLoteArchivoValue;
  expedienteAutorizacion: string | null;
  fechaAutorizacion: string | null;
}

/** Acquires `FOR UPDATE` on `lote_archivo_recetas` (permitted by column UPDATE grants). */
export async function lockLoteParaAccion(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<LoteParaAccion | null> {
  const rows = await tx.$queryRaw<{ id: string; estado: EstadoLoteArchivoValue; expediente_autorizacion: string | null; fecha_autorizacion: string | null }[]>`
    SELECT id, estado, expediente_autorizacion, fecha_autorizacion::text AS fecha_autorizacion
    FROM fsj.lote_archivo_recetas
    WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid
    FOR UPDATE
  `;
  const row = rows[0];
  if (!row) return null;
  return { id: row.id, estado: row.estado, expedienteAutorizacion: row.expediente_autorizacion, fechaAutorizacion: row.fecha_autorizacion };
}

export async function solicitarDestruccionDb(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<void> {
  await tx.loteArchivoRecetas.update({ where: { id, tenantId }, data: { estado: "DESTRUCCION_SOLICITADA" } });
}

export async function autorizarDestruccionDb(tx: Prisma.TransactionClient, tenantId: string, id: string, input: { expedienteAutorizacion: string; fechaAutorizacion: string }): Promise<void> {
  await tx.loteArchivoRecetas.update({
    where: { id, tenantId },
    data: { estado: "DESTRUCCION_AUTORIZADA", expedienteAutorizacion: input.expedienteAutorizacion, fechaAutorizacion: new Date(`${input.fechaAutorizacion}T00:00:00Z`) },
  });
}

export async function registrarDestruccionDb(tx: Prisma.TransactionClient, tenantId: string, id: string, input: { fechaDestruccion: string }): Promise<void> {
  await tx.loteArchivoRecetas.update({
    where: { id, tenantId },
    data: { estado: "DESTRUIDO", fechaDestruccion: new Date(`${input.fechaDestruccion}T00:00:00Z`) },
  });
}

/** Uses `SECURITY DEFINER` `fsj.listar_tenants_activos()` because `fsj.tenant` is RLS-scoped and platform tx has no tenant. */
export async function listActiveTenantIds(tx: Prisma.TransactionClient): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM fsj.listar_tenants_activos() AS id`;
  return rows.map((r) => r.id);
}

export async function getResumenDestruccion(tx: Prisma.TransactionClient, tenantId: string): Promise<{ cantidad: number }> {
  const cantidad = await tx.loteArchivoRecetas.count({ where: { tenantId, estado: "PLAZO_CUMPLIDO" } });
  return { cantidad };
}

export async function getSistemaUsuarioId(tx: Prisma.TransactionClient, tenantId: string): Promise<string | null> {
  const row = await tx.usuario.findFirst({ where: { tenantId, esTecnico: true }, select: { id: true } });
  return row?.id ?? null;
}

export interface LoteMovidoAPlazoCumplido {
  id: string;
  numero: string;
}

/** Idempotent: only matches `EN_ARCHIVO` rows whose retention period is `<= fsj.jornada_actual`, then audits each move. */
export async function moverPlazoCumplidoTenant(
  tx: Prisma.TransactionClient,
  tenantId: string,
  actorId: string,
  motivo: string,
): Promise<LoteMovidoAPlazoCumplido[]> {
  const plazos = await getPlazosArchivo(tx, tenantId);
  const rows = await tx.$queryRaw<{ id: string; numero: bigint; periodo_hasta: Date; incluye_controladas: boolean }[]>`
    UPDATE fsj.lote_archivo_recetas l
    SET estado = 'PLAZO_CUMPLIDO'
    WHERE l.tenant_id = ${tenantId}::uuid
      AND l.estado = 'EN_ARCHIVO'
      AND fsj.jornada_actual(l.tenant_id) >= ${vencimientoFragment(plazos)}
    RETURNING l.id, l.numero, l.periodo_hasta, l.incluye_controladas
  `;

  for (const row of rows) {
    await auditRecord(tx, {
      tenantId,
      usuarioId: actorId,
      entidad: "lote_archivo_recetas",
      entidadId: row.id,
      accion: TipoAccion.CAMBIAR_ESTADO,
      valorAnterior: { estado: "EN_ARCHIVO" },
      valorNuevo: { estado: "PLAZO_CUMPLIDO" },
      motivo,
    });
  }

  return rows.map((r) => ({ id: r.id, numero: r.numero.toString() }));
}
