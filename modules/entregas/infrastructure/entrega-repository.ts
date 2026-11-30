/** Prisma/SQL repository for `fsj.entrega` and delivery-related `fsj.receta` operations (runs inside an open tenant tx). */
import type { Prisma } from "@/generated/prisma/client";
import type { FormaFarmaceutica } from "@/generated/prisma/enums";
import type { EstadoReceta } from "@/modules/recetas/domain/receta";
import { FORMA_FARMACEUTICA_LABELS } from "@/shared/labels/enum-labels";
import { rangoDeJornadas } from "@/shared/time/jornada";
import { buscarPersonasPorNombre } from "@/shared/db/busqueda-persona";
import { calcularItemsEntregables, domicilioDeEnvio } from "../domain/entrega";
import type { ModalidadEntrega, ItemParaEntrega } from "../domain/entrega";
import { parseDiasRetiroVencido } from "../domain/retiro-vencido";
import type { PreparadoConVencimiento } from "../domain/retiro-vencido";

export async function jornadaActualTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const rows = await tx.$queryRaw<{ jornada: string }[]>`
    SELECT fsj.jornada_actual(${tenantId}::uuid)::text AS jornada
  `;
  if (!rows[0]) throw new Error(`jornadaActualTenant: no row for tenant ${tenantId}`);
  return rows[0].jornada;
}

/** Reads `dias_retiro_vencido` (openspec/specs/retiro-vencido/spec.md RV1), falling back to the default when missing/invalid (`0` = disabled). */
export async function getDiasRetiroVencido(tx: Prisma.TransactionClient, tenantId: string): Promise<number> {
  const row = await tx.parametro.findUnique({
    where: { tenantId_clave: { tenantId, clave: "dias_retiro_vencido" } },
    select: { valor: true },
  });
  return parseDiasRetiroVencido(row?.valor);
}

/** Locks `fsj.receta` (`FOR UPDATE`) before reading: `fsj_app` only has partial UPDATE grants on `fsj.entrega`. */
export async function lockRecetaParaAccion(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.receta WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE
  `;
  return rows.length === 1;
}

export interface RecetaParaEntrega {
  id: string;
  estado: EstadoReceta;
  pagada: boolean;
  domicilioPaciente: string | null;
  domicilioEntrega: string | null;
}

export async function getRecetaParaEntrega(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<RecetaParaEntrega | null> {
  return tx.receta.findUnique({
    where: { id, tenantId },
    select: { id: true, estado: true, pagada: true, domicilioPaciente: true, domicilioEntrega: true },
  }) as Promise<RecetaParaEntrega | null>;
}

export async function getRepartidorParaAsignar(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<{ id: string; activo: boolean } | null> {
  return tx.repartidor.findFirst({ where: { id, tenantId }, select: { id: true, activo: true } });
}

export async function hayRepartidoresActivos(tx: Prisma.TransactionClient, tenantId: string): Promise<boolean> {
  const row = await tx.repartidor.findFirst({ where: { tenantId, activo: true }, select: { id: true } });
  return row !== null;
}

export interface RepartidorDeEntrega {
  id: string;
  nombre: string;
  apellido: string;
  telefono: string;
}

/** Includes inactive repartidores, as deactivated ones keep their pending envíos (E3). */
export async function getRepartidorDeEntrega(tx: Prisma.TransactionClient, tenantId: string, repartidorId: string): Promise<RepartidorDeEntrega | null> {
  return tx.repartidor.findFirst({ where: { id: repartidorId, tenantId }, select: { id: true, nombre: true, apellido: true, telefono: true } });
}

/** Sets all three payment columns together to satisfy `receta_pagada_check`. */
export async function marcarRecetaPagada(tx: Prisma.TransactionClient, tenantId: string, id: string, usuarioId: string): Promise<void> {
  await tx.receta.update({ where: { id, tenantId }, data: { pagada: true, pagadaEn: new Date(), pagadaPorId: usuarioId } });
}

/** E4: writes only `domicilio_entrega` (a receta in PREPARADA cannot be edited otherwise). */
export async function actualizarDomicilioReceta(tx: Prisma.TransactionClient, tenantId: string, id: string, domicilio: string): Promise<void> {
  await tx.receta.update({ where: { id, tenantId }, data: { domicilioEntrega: domicilio } });
}

/** Clears all three payment columns together (`receta_pagada_check`); only valid once no longer ENTREGADA (INV-R14). */
export async function desmarcarRecetaPagada(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<void> {
  await tx.receta.update({ where: { id, tenantId }, data: { pagada: false, pagadaEn: null, pagadaPorId: null } });
}

export async function recetaEstaArchivada(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<boolean> {
  const receta = await tx.receta.findUnique({ where: { id, tenantId }, select: { loteArchivoId: true } });
  return receta?.loteArchivoId != null;
}

export interface RetiroVencidoDeReceta {
  /** Last entry into PREPARADA; retiro plazo counts from it. */
  preparadaEn: Date | null;
  /** Set when archived (INV-ARC-006): prevents reactivation (RV4). */
  loteArchivoId: string | null;
  loteNumero: string | null;
}

export async function getRetiroVencidoDeReceta(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<RetiroVencidoDeReceta | null> {
  const row = await tx.receta.findUnique({
    where: { id, tenantId },
    select: { preparadaEn: true, loteArchivoId: true, loteArchivo: { select: { numero: true } } },
  });
  if (!row) return null;
  return { preparadaEn: row.preparadaEn, loteArchivoId: row.loteArchivoId, loteNumero: row.loteArchivo ? row.loteArchivo.numero.toString() : null };
}

/** Confirmed preparaciones with their snapshotted `fecha_vencimiento` for RV5 evaluation. */
export async function getPreparadosConVencimiento(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<PreparadoConVencimiento[]> {
  const rows = await tx.$queryRaw<{ descripcion: string | null; forma: FormaFarmaceutica; fecha_vencimiento: string | null }[]>`
    SELECT ir.descripcion, ir.forma_farmaceutica::text AS forma, p.fecha_vencimiento::text AS fecha_vencimiento
    FROM fsj.preparacion p
    JOIN fsj.item_receta ir ON ir.tenant_id = p.tenant_id AND ir.id = p.item_receta_id
    WHERE p.tenant_id = ${tenantId}::uuid AND ir.receta_id = ${recetaId}::uuid AND p.estado = 'CONFIRMADA'
    ORDER BY p.fecha_vencimiento NULLS LAST, ir.id
  `;
  return rows.map((r) => ({ etiqueta: r.descripcion?.trim() || FORMA_FARMACEUTICA_LABELS[r.forma] || r.forma, fechaVencimiento: r.fecha_vencimiento }));
}

export interface EntregaMovida {
  entregaId: string;
  modalidad: ModalidadEntrega;
}

/**
 * Copies the entrega to `fsj.entrega_anulada` (preserving `repartidor_id`, E6) before deleting it (INV-ENT-004).
 * Returns `null` when the receta has no entrega.
 */
export async function moverEntregaAAnuladas(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; recetaId: string; motivo: string; anuladaPorId: string },
): Promise<EntregaMovida | null> {
  const copiadas = await tx.$queryRaw<{ entrega_id: string; modalidad: ModalidadEntrega }[]>`
    INSERT INTO fsj.entrega_anulada
      (tenant_id, entrega_id, receta_id, modalidad, entregada_por_id, entregada_en, firma_recibida, firma_recibida_en, fecha_archivo_receta, repartidor_id, motivo, anulada_por_id)
    SELECT e.tenant_id, e.id, e.receta_id, e.modalidad, e.entregada_por_id, e.entregada_en, e.firma_recibida, e.firma_recibida_en, e.fecha_archivo_receta, e.repartidor_id,
           ${input.motivo}, ${input.anuladaPorId}::uuid
    FROM fsj.entrega e
    WHERE e.tenant_id = ${input.tenantId}::uuid AND e.receta_id = ${input.recetaId}::uuid
    RETURNING entrega_id, modalidad::text AS modalidad
  `;
  const copiada = copiadas[0];
  if (!copiada) return null;
  await tx.$executeRaw`DELETE FROM fsj.entrega WHERE tenant_id = ${input.tenantId}::uuid AND id = ${copiada.entrega_id}::uuid`;
  return { entregaId: copiada.entrega_id, modalidad: copiada.modalidad };
}

export async function getItemsParaEntregaDeRecetas(tx: Prisma.TransactionClient, tenantId: string, recetaIds: string[]): Promise<Map<string, ItemParaEntrega[]>> {
  const porReceta = new Map<string, ItemParaEntrega[]>();
  if (recetaIds.length === 0) return porReceta;
  const rows = await tx.$queryRaw<{ receta_id: string; item_id: string; estado: "PENDIENTE" | "VIGENTE" | "SIN_EFECTO" }[]>`
    SELECT
      ir.receta_id,
      ir.id AS item_id,
      CASE
        WHEN a.id IS NULL THEN 'PENDIENTE'
        WHEN a.estado = 'ANULADO' OR EXISTS (
          SELECT 1 FROM fsj.asiento_recetario r WHERE r.tenant_id = a.tenant_id AND r.asiento_original_id = a.id
        ) THEN 'SIN_EFECTO'
        ELSE 'VIGENTE'
      END AS estado
    FROM fsj.item_receta ir
    LEFT JOIN fsj.preparacion p ON p.tenant_id = ir.tenant_id AND p.item_receta_id = ir.id AND p.estado = 'CONFIRMADA'
    -- D8 (migration 0082): the SISTEMA asiento of the preparación, legacy per-ítem or por receta.
    LEFT JOIN fsj.v_asiento_sistema_preparacion v ON v.tenant_id = p.tenant_id AND v.preparacion_id = p.id
    LEFT JOIN fsj.asiento_recetario a ON a.tenant_id = v.tenant_id AND a.id = v.asiento_recetario_id
    WHERE ir.tenant_id = ${tenantId}::uuid AND ir.receta_id = ANY(${recetaIds}::uuid[])
  `;
  for (const r of rows) {
    const items = porReceta.get(r.receta_id) ?? [];
    items.push({ id: r.item_id, estadoAsiento: r.estado });
    porReceta.set(r.receta_id, items);
  }
  return porReceta;
}

export async function getItemsParaEntrega(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<ItemParaEntrega[]> {
  return (await getItemsParaEntregaDeRecetas(tx, tenantId, [recetaId])).get(recetaId) ?? [];
}

export async function actualizarEstadoReceta(tx: Prisma.TransactionClient, tenantId: string, id: string, estado: EstadoReceta): Promise<void> {
  await tx.receta.update({ where: { id, tenantId }, data: { estado } });
}

export interface NuevaEntregaInput {
  tenantId: string;
  recetaId: string;
  modalidad: ModalidadEntrega;
  entregadaPorId: string;
  repartidorId?: string | null;
}

/** Must run before updating `receta.estado` to ENTREGADA (INV-ENT-002). */
export async function insertEntrega(tx: Prisma.TransactionClient, input: NuevaEntregaInput): Promise<{ id: string }> {
  return tx.entrega.create({
    data: {
      tenantId: input.tenantId,
      recetaId: input.recetaId,
      modalidad: input.modalidad,
      entregadaPorId: input.entregadaPorId,
      repartidorId: input.repartidorId ?? null,
    },
    select: { id: true },
  });
}

/** E5: reassigns `repartidor_id`; INV-ENT-005 prevents clearing it. */
export async function cambiarRepartidorDeEntrega(tx: Prisma.TransactionClient, tenantId: string, entregaId: string, repartidorId: string): Promise<void> {
  await tx.entrega.update({ where: { id: entregaId, tenantId }, data: { repartidorId } });
}

export interface EntregaRow {
  id: string;
  modalidad: ModalidadEntrega;
  entregadaEn: Date;
  firmaRecibida: boolean;
  firmaRecibidaEn: Date | null;
  /** Null for retiros and legacy envíos (E7). */
  repartidorId: string | null;
}

/** `recetaId` is `@unique` (not compound with `tenantId`); RLS isolates the row and `tenantId` is re-checked defensively. */
export async function getEntregaPorReceta(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<EntregaRow | null> {
  const row = await tx.entrega.findUnique({
    where: { recetaId },
    select: { id: true, tenantId: true, modalidad: true, entregadaEn: true, firmaRecibida: true, firmaRecibidaEn: true, repartidorId: true },
  });
  if (!row || row.tenantId !== tenantId) return null;
  return {
    id: row.id,
    modalidad: row.modalidad,
    entregadaEn: row.entregadaEn,
    firmaRecibida: row.firmaRecibida,
    firmaRecibidaEn: row.firmaRecibidaEn,
    repartidorId: row.repartidorId,
  };
}

/** Updates `entrega.firma_recibida` before `receta.estado` so INV-ENT-002 sees `firma_recibida = true`. */
export async function confirmarFirmaYEntregar(
  tx: Prisma.TransactionClient,
  tenantId: string,
  input: { recetaId: string; entregaId: string },
): Promise<void> {
  await tx.entrega.update({
    where: { id: input.entregaId, tenantId },
    data: { firmaRecibida: true, firmaRecibidaEn: new Date() },
  });

  await tx.receta.update({ where: { id: input.recetaId, tenantId }, data: { estado: "ENTREGADA" } });
}

export interface EntregaPendienteItem {
  id: string;
  numeroInterno: string;
  pacienteNombre: string;
  pacienteApellido: string;
  medicoNombre: string;
  medicoApellido: string;
  estado: EstadoReceta;
  fechaIngreso: Date;
  /** ENVIADA_PEND_FIRMA only: whole days since `entrega.entregada_en`. */
  diasEsperandoFirma: number | null;
  pagada: boolean;
  /** Null when unquoted or viewer lacks `cotizaciones.ver`. */
  precio: string | null;
  precioIncompleto: boolean;
}

export interface ListEntregasPendientesFilter {
  tenantId: string;
  search?: string;
  estado?: EstadoReceta;
  numeroInterno?: string;
  ingresoDesde?: string; // YYYY-MM-DD, tenant time zone (inclusive)
  ingresoHasta?: string; // YYYY-MM-DD, tenant time zone (inclusive)
  page: number;
  pageSize: number;
  conPrecio: boolean;
}

interface PrecioReceta {
  precio: string | null;
  precioIncompleto: boolean;
}

/** Sums each item's latest cotización per receta (INV-R06). */
async function preciosDeRecetas(tx: Prisma.TransactionClient, tenantId: string, recetaIds: string[]): Promise<Map<string, PrecioReceta>> {
  if (recetaIds.length === 0) return new Map();
  const rows = await tx.$queryRaw<{ receta_id: string; items: number; cotizados: number; total: string | null; parcial: boolean | null }[]>`
    SELECT ir.receta_id,
           count(*)::int AS items,
           count(v.precio_final)::int AS cotizados,
           sum(v.precio_final)::text AS total,
           bool_or(v.es_parcial OR v.es_incompleta) AS parcial
    FROM fsj.item_receta ir
    LEFT JOIN LATERAL (
      SELECT c.precio_final, c.es_parcial, c.es_incompleta
      FROM fsj.cotizacion c
      WHERE c.tenant_id = ir.tenant_id AND c.item_receta_id = ir.id
      ORDER BY c.calculada_en DESC, c.id DESC
      LIMIT 1
    ) v ON true
    WHERE ir.tenant_id = ${tenantId}::uuid AND ir.receta_id = ANY(${recetaIds}::uuid[])
    GROUP BY ir.receta_id
  `;
  return new Map(
    rows.map((r) => [r.receta_id, { precio: r.cotizados > 0 ? r.total : null, precioIncompleto: r.cotizados < r.items || r.parcial === true }]),
  );
}

/** Default listing excludes RETIRO_VENCIDO unless explicitly filtered. */
const ESTADOS_LISTADO_ENTREGAS: EstadoReceta[] = ["PREPARADA", "ENVIADA_PEND_FIRMA"];

/** Interprets `YYYY-MM-DD` bounds in the tenant's time zone, not UTC. */
async function rangoIngreso(tx: Prisma.TransactionClient, filter: ListEntregasPendientesFilter): Promise<Prisma.DateTimeFilter> {
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: filter.tenantId }, select: { zonaHoraria: true } });
  const { desde, hastaExclusivo } = rangoDeJornadas(filter.ingresoDesde, filter.ingresoHasta, tenant.zonaHoraria);
  return { ...(desde ? { gte: desde } : {}), ...(hastaExclusivo ? { lt: hastaExclusivo } : {}) };
}

export async function listEntregasPendientes(tx: Prisma.TransactionClient, filter: ListEntregasPendientesFilter): Promise<{ items: EntregaPendienteItem[]; total: number }> {
  const where: Prisma.RecetaWhereInput = {
    tenantId: filter.tenantId,
    estado: filter.estado ? filter.estado : { in: ESTADOS_LISTADO_ENTREGAS },
    ...(filter.numeroInterno && filter.numeroInterno.trim().length > 0
      ? { numeroInterno: BigInt(filter.numeroInterno.trim().replace(/[^0-9]/g, "") || "-1") }
      : {}),
    ...(filter.ingresoDesde || filter.ingresoHasta ? { fechaIngreso: await rangoIngreso(tx, filter) } : {}),
    ...(filter.search && filter.search.trim().length > 0
      ? { pacienteId: { in: await buscarPersonasPorNombre(tx, "paciente", filter.tenantId, filter.search) } }
      : {}),
  };
  const skip = (filter.page - 1) * filter.pageSize;

  const total = await tx.receta.count({ where });
  const rows = await tx.receta.findMany({
    where,
    orderBy: [{ fechaIngreso: "asc" }],
    skip,
    take: filter.pageSize,
    select: {
      id: true,
      numeroInterno: true,
      estado: true,
      fechaIngreso: true,
      pagada: true,
      paciente: { select: { nombre: true, apellido: true } },
      medico: { select: { nombre: true, apellido: true } },
      entrega: { select: { entregadaEn: true } },
    },
  });
  const ahora = Date.now();
  const precios = filter.conPrecio ? await preciosDeRecetas(tx, filter.tenantId, rows.map((r) => r.id)) : new Map<string, PrecioReceta>();

  return {
    items: rows.map((r) => ({
      id: r.id,
      numeroInterno: r.numeroInterno.toString(),
      pacienteNombre: r.paciente.nombre,
      pacienteApellido: r.paciente.apellido,
      medicoNombre: r.medico.nombre,
      medicoApellido: r.medico.apellido,
      estado: r.estado,
      fechaIngreso: r.fechaIngreso,
      diasEsperandoFirma:
        r.estado === "ENVIADA_PEND_FIRMA" && r.entrega ? Math.max(0, Math.floor((ahora - r.entrega.entregadaEn.getTime()) / 86_400_000)) : null,
      pagada: r.pagada,
      precio: precios.get(r.id)?.precio ?? null,
      precioIncompleto: precios.get(r.id)?.precioIncompleto ?? false,
    })),
    total,
  };
}

export async function zonaHorariaTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { zonaHoraria: true } });
  return tenant.zonaHoraria;
}

export interface FarmaciaParaHoja {
  nombre: string;
  telefonoFijo: string | null;
  telefonoCelular: string | null;
}

export async function getFarmaciaParaHoja(tx: Prisma.TransactionClient, tenantId: string): Promise<FarmaciaParaHoja> {
  const tenant = await tx.tenant.findUniqueOrThrow({
    where: { id: tenantId },
    select: { razonSocial: true, nombreFantasia: true, telefonoFijo: true, telefonoCelular: true },
  });
  return { nombre: tenant.nombreFantasia ?? tenant.razonSocial, telefonoFijo: tenant.telefonoFijo, telefonoCelular: tenant.telefonoCelular };
}

export interface EnvioDeRepartidor {
  recetaId: string;
  numeroInterno: string;
  entregadaEn: Date;
  pacienteApellido: string;
  pacienteNombre: string;
  pacienteDni: string | null;
  pacienteTelefono: string | null;
  /** Current `domicilioDeEnvio` (not frozen at envío time). */
  domicilio: string | null;
  pagada: boolean;
  itemsPreparados: number;
  precio: string | null;
  precioIncompleto: boolean;
}

export interface ListEnviosDeRepartidorFilter {
  tenantId: string;
  repartidorId: string;
  /** YYYY-MM-DD in tenant time zone, or null for all pending envíos. */
  fecha: string | null;
  conPrecio: boolean;
}

/** E8/E9: pending envíos (ENVIADA_PEND_FIRMA), optionally filtered by a calendar day in the tenant's time zone. */
export async function listEnviosDeRepartidor(tx: Prisma.TransactionClient, filter: ListEnviosDeRepartidorFilter): Promise<EnvioDeRepartidor[]> {
  let entregadaEn: Prisma.DateTimeFilter | undefined;
  if (filter.fecha) {
    const { desde, hastaExclusivo } = rangoDeJornadas(filter.fecha, filter.fecha, await zonaHorariaTenant(tx, filter.tenantId));
    entregadaEn = { ...(desde ? { gte: desde } : {}), ...(hastaExclusivo ? { lt: hastaExclusivo } : {}) };
  }

  const rows = await tx.receta.findMany({
    where: {
      tenantId: filter.tenantId,
      estado: "ENVIADA_PEND_FIRMA",
      entrega: { is: { repartidorId: filter.repartidorId, ...(entregadaEn ? { entregadaEn } : {}) } },
    },
    orderBy: [{ entrega: { entregadaEn: "asc" } }, { numeroInterno: "asc" }],
    select: {
      id: true,
      numeroInterno: true,
      domicilioPaciente: true,
      domicilioEntrega: true,
      pagada: true,
      paciente: { select: { apellido: true, nombre: true, dni: true, telefono: true } },
      entrega: { select: { entregadaEn: true } },
    },
  });

  const recetaIds = rows.map((r) => r.id);
  const itemsPorReceta = await getItemsParaEntregaDeRecetas(tx, filter.tenantId, recetaIds);
  const precios = filter.conPrecio ? await preciosDeRecetas(tx, filter.tenantId, recetaIds) : new Map<string, PrecioReceta>();

  return rows.flatMap((r) =>
    r.entrega
      ? [
          {
            recetaId: r.id,
            numeroInterno: r.numeroInterno.toString(),
            entregadaEn: r.entrega.entregadaEn,
            pacienteApellido: r.paciente.apellido,
            pacienteNombre: r.paciente.nombre,
            pacienteDni: r.paciente.dni,
            pacienteTelefono: r.paciente.telefono,
            domicilio: domicilioDeEnvio(r.domicilioPaciente, r.domicilioEntrega),
            pagada: r.pagada,
            itemsPreparados: calcularItemsEntregables(itemsPorReceta.get(r.id) ?? []).entregables.length,
            precio: precios.get(r.id)?.precio ?? null,
            precioIncompleto: precios.get(r.id)?.precioIncompleto ?? false,
          },
        ]
      : [],
  );
}
