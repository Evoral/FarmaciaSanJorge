/**
 * Frozen `*_texto` snapshot columns are never resolved by FK (INV-L05); `recetaNumeroInterno` is display-only
 * and never hashed. SISTEMA asientos are either legacy per-ítem (`preparacionId`) or por receta (`recetaId`),
 * while RECTIFICATIVO resolves through its original.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { EstadoAsiento, OrigenAsiento } from "@/generated/prisma/enums";
import type { ListAsientosRecetarioFiltro, ExportarLibroFiltro } from "../domain/filtros";

/** Overwritten by trigger `fsj.asiento_recetario_preparar` before the row is visible. */
const PLACEHOLDER_UUID = "00000000-0000-0000-0000-000000000000";
const PLACEHOLDER_DATE = new Date(0);

export interface AnulacionResumen {
  motivo: string;
  anuladoPorNombre: string;
  autorizadoPorNombre: string;
  anuladoEn: Date;
}

export interface AsientoListItem {
  id: string;
  numeroCorrelativo: string;
  fechaAsiento: string; // YYYY-MM-DD
  origen: OrigenAsiento;
  estado: EstadoAsiento;
  pacienteTexto: string;
  medicoTexto: string;
  formulaTexto: string;
  cierreFirmado: boolean;
  anulacion: AnulacionResumen | null;
  rectificativoNumeroCorrelativo: string | null;
  asientoOriginalNumeroCorrelativo: string | null;
  /** Display-only `receta.numero_interno`, never a frozen snapshot or hashed. */
  recetaNumeroInterno: string | null;
}

export interface AsientoListResult {
  items: AsientoListItem[];
  total: number;
  page: number;
  pageSize: number;
}

function nombreCompleto(u: { nombre: string; apellido: string }): string {
  return `${u.apellido}, ${u.nombre}`;
}

function whereDeFiltro(tenantId: string, filtro: Pick<ListAsientosRecetarioFiltro, "fechaDesde" | "fechaHasta" | "numeroDesde" | "numeroHasta" | "estado" | "texto">): Prisma.AsientoRecetarioWhereInput {
  return {
    tenantId,
    fechaAsiento: filtro.fechaDesde || filtro.fechaHasta ? { gte: filtro.fechaDesde ? new Date(filtro.fechaDesde) : undefined, lte: filtro.fechaHasta ? new Date(filtro.fechaHasta) : undefined } : undefined,
    numeroCorrelativo: filtro.numeroDesde !== undefined || filtro.numeroHasta !== undefined ? { gte: filtro.numeroDesde, lte: filtro.numeroHasta } : undefined,
    estado: filtro.estado,
    OR: filtro.texto
      ? [
          { pacienteTexto: { contains: filtro.texto, mode: "insensitive" } },
          { medicoTexto: { contains: filtro.texto, mode: "insensitive" } },
        ]
      : undefined,
  };
}

const LIST_SELECT = {
  id: true,
  numeroCorrelativo: true,
  fechaAsiento: true,
  origen: true,
  estado: true,
  pacienteTexto: true,
  medicoTexto: true,
  formulaTexto: true,
  cierreDiarioId: true,
  anulacion: { select: { motivo: true, anuladoEn: true, anuladoPor: { select: { nombre: true, apellido: true } }, autorizadoPor: { select: { nombre: true, apellido: true } } } },
  rectificativos: { select: { numeroCorrelativo: true }, take: 1 },
  preparacion: { select: { itemRecetaId: true } },
  receta: { select: { numeroInterno: true } },
  asientoOriginal: { select: { numeroCorrelativo: true, preparacion: { select: { itemRecetaId: true } }, receta: { select: { numeroInterno: true } } } },
} satisfies Prisma.AsientoRecetarioSelect;

type AsientoRow = Prisma.AsientoRecetarioGetPayload<{ select: typeof LIST_SELECT }>;

function asientoConReceta(row: AsientoRow): Pick<AsientoRow, "preparacion" | "receta"> | null {
  return row.origen === "RECTIFICATIVO" ? row.asientoOriginal : row;
}

function itemRecetaIdLegacy(row: AsientoRow): string | null {
  return asientoConReceta(row)?.preparacion?.itemRecetaId ?? null;
}

async function numerosDeReceta(tx: Prisma.TransactionClient, tenantId: string, rows: readonly AsientoRow[]): Promise<Map<string, string>> {
  const itemIds = [...new Set(rows.map(itemRecetaIdLegacy).filter((id): id is string => id !== null))];
  if (itemIds.length === 0) return new Map();
  const items = await tx.itemReceta.findMany({ where: { tenantId, id: { in: itemIds } }, select: { id: true, receta: { select: { numeroInterno: true } } } });
  return new Map(items.map((item) => [item.id, item.receta.numeroInterno.toString()]));
}

async function toListItems(tx: Prisma.TransactionClient, tenantId: string, rows: readonly AsientoRow[]): Promise<AsientoListItem[]> {
  const numeros = await numerosDeReceta(tx, tenantId, rows);
  return rows.map((row) => {
    const porReceta = asientoConReceta(row)?.receta?.numeroInterno.toString() ?? null;
    const itemRecetaId = itemRecetaIdLegacy(row);
    return toListItem(row, porReceta ?? (itemRecetaId ? (numeros.get(itemRecetaId) ?? null) : null));
  });
}

function toListItem(row: AsientoRow, recetaNumeroInterno: string | null): AsientoListItem {
  return {
    id: row.id,
    numeroCorrelativo: row.numeroCorrelativo.toString(),
    fechaAsiento: row.fechaAsiento.toISOString().slice(0, 10),
    origen: row.origen,
    estado: row.estado,
    pacienteTexto: row.pacienteTexto,
    medicoTexto: row.medicoTexto,
    formulaTexto: row.formulaTexto,
    cierreFirmado: row.cierreDiarioId !== null,
    anulacion: row.anulacion
      ? {
          motivo: row.anulacion.motivo,
          anuladoEn: row.anulacion.anuladoEn,
          anuladoPorNombre: nombreCompleto(row.anulacion.anuladoPor),
          autorizadoPorNombre: nombreCompleto(row.anulacion.autorizadoPor),
        }
      : null,
    rectificativoNumeroCorrelativo: row.rectificativos[0] ? row.rectificativos[0].numeroCorrelativo.toString() : null,
    asientoOriginalNumeroCorrelativo: row.asientoOriginal ? row.asientoOriginal.numeroCorrelativo.toString() : null,
    recetaNumeroInterno,
  };
}

export async function listAsientosRecetario(tx: Prisma.TransactionClient, tenantId: string, filtro: ListAsientosRecetarioFiltro): Promise<AsientoListResult> {
  const where = whereDeFiltro(tenantId, filtro);
  const rows = await tx.asientoRecetario.findMany({
    where,
    select: LIST_SELECT,
    // Latest asiento first on screen; the export keeps the book's ascending order.
    orderBy: { numeroCorrelativo: "desc" },
    skip: (filtro.page - 1) * filtro.pageSize,
    take: filtro.pageSize,
  });
  const total = await tx.asientoRecetario.count({ where });
  return { items: await toListItems(tx, tenantId, rows), total, page: filtro.page, pageSize: filtro.pageSize };
}

export async function* iterarAsientosParaExportar(tx: Prisma.TransactionClient, tenantId: string, filtro: ExportarLibroFiltro, pageSize: number): AsyncGenerator<AsientoListItem[]> {
  const where = whereDeFiltro(tenantId, filtro);
  let skip = 0;
  for (;;) {
    const rows = await tx.asientoRecetario.findMany({ where, select: LIST_SELECT, orderBy: { numeroCorrelativo: "asc" }, skip, take: pageSize });
    if (rows.length === 0) return;
    yield await toListItems(tx, tenantId, rows);
    if (rows.length < pageSize) return;
    skip += pageSize;
  }
}

export interface DetalleAsientoItem {
  descripcion: string;
  cantidad: string;
  unidadTexto: string;
  orden: number;
}

/** Authorization recorded for this RECTIFICATIVO asiento (distinct from the original's summary). */
export interface RectificacionResumen {
  motivo: string;
  autorizadoPorNombre: string;
}

export interface AsientoDetalle extends AsientoListItem {
  detalles: DetalleAsientoItem[];
  rectificacion: RectificacionResumen | null;
  /** Display labels for the covered `item_receta`s (not frozen `*_texto` snapshots under INV-L05). */
  itemLabels: string[];
}

const SELECT_ITEM_LABEL = { descripcion: true, formaFarmaceutica: true } satisfies Prisma.ItemRecetaSelect;

const DETAIL_SELECT = {
  ...LIST_SELECT,
  preparaciones: { select: { preparacion: { select: { itemRecetaId: true } } }, orderBy: { orden: "asc" } },
  asientoOriginal: {
    select: {
      numeroCorrelativo: true,
      preparacion: { select: { itemRecetaId: true } },
      receta: { select: { numeroInterno: true } },
      preparaciones: { select: { preparacion: { select: { itemRecetaId: true } } }, orderBy: { orden: "asc" } },
    },
  },
  detalles: { select: { descripcion: true, cantidad: true, unidadTexto: true, orden: true }, orderBy: { orden: "asc" } },
  rectificacion: { select: { motivo: true, autorizadoPor: { select: { nombre: true, apellido: true } } } },
} satisfies Prisma.AsientoRecetarioSelect;

export async function getAsientoRecetario(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<AsientoDetalle | null> {
  const row = await tx.asientoRecetario.findUnique({ where: { id, tenantId }, select: DETAIL_SELECT });
  if (!row) return null;

  const fuente = row.origen === "RECTIFICATIVO" ? row.asientoOriginal : row;
  const itemIds = fuente ? (fuente.preparacion ? [fuente.preparacion.itemRecetaId] : fuente.preparaciones.map((p) => p.preparacion.itemRecetaId)) : [];
  const items = itemIds.length > 0 ? await tx.itemReceta.findMany({ where: { tenantId, id: { in: itemIds } }, select: { id: true, ...SELECT_ITEM_LABEL, receta: { select: { numeroInterno: true } } } }) : [];
  const itemPorId = new Map(items.map((item) => [item.id, item]));
  const itemLabels = itemIds.flatMap((itemId) => {
    const item = itemPorId.get(itemId);
    return item ? [item.descripcion ?? item.formaFarmaceutica] : [];
  });
  const recetaNumeroInterno = fuente?.receta?.numeroInterno.toString() ?? items[0]?.receta.numeroInterno.toString() ?? null;

  return {
    ...toListItem(row, recetaNumeroInterno),
    itemLabels,
    detalles: row.detalles.map((d) => ({ descripcion: d.descripcion, cantidad: d.cantidad.toString(), unidadTexto: d.unidadTexto, orden: d.orden })),
    rectificacion: row.rectificacion ? { motivo: row.rectificacion.motivo, autorizadoPorNombre: nombreCompleto(row.rectificacion.autorizadoPor) } : null,
  };
}

/**
 * Serializes concurrent anulación/rectificación attempts on the same asiento via `pg_advisory_xact_lock`
 * instead of `SELECT ... FOR UPDATE`: UPDATE on `fsj.asiento_recetario` is revoked from `fsj_app` (INV-X01),
 * so `FOR UPDATE` fails with permission denied. DB unique constraints and triggers remain the real backstop.
 */
export async function lockAsientoParaAnular(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<boolean> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('asiento_recetario:' || ${tenantId} || ':' || ${id}, 0))`;
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.asiento_recetario WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid
  `;
  return rows.length === 1;
}

export interface AsientoParaAnular {
  id: string;
  estado: EstadoAsiento;
  cierreDiarioId: string | null;
  numeroCorrelativo: string;
  preparacionId: string | null;
  recetaId: string | null;
}

export async function getAsientoParaAnular(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<AsientoParaAnular | null> {
  const row = await tx.asientoRecetario.findUnique({
    where: { id, tenantId },
    select: { id: true, estado: true, cierreDiarioId: true, numeroCorrelativo: true, preparacionId: true, recetaId: true },
  });
  if (!row) return null;
  return { ...row, numeroCorrelativo: row.numeroCorrelativo.toString() };
}

export interface InsertAnulacionInput {
  tenantId: string;
  asientoId: string;
  motivo: string;
  autorizadoPorId: string;
  anuladoPorId: string;
}

/** Trigger flips the asiento to ANULADO (INV-L09) and re-validates INV-L02/INV-U05 in DB. */
export async function insertAnulacionAsiento(tx: Prisma.TransactionClient, input: InsertAnulacionInput): Promise<{ id: string }> {
  return tx.anulacionAsiento.create({
    data: {
      tenantId: input.tenantId,
      asientoId: input.asientoId,
      motivo: input.motivo,
      autorizadoPorId: input.autorizadoPorId,
      anuladoPorId: input.anuladoPorId,
    },
    select: { id: true },
  });
}

export interface LibroAbierto {
  id: string;
  tipo: "RECETARIO" | "PSICOTROPICO" | "ESTUPEFACIENTE";
}

/** At most one open libro per tipo (enforced by DB partial unique index). */
export async function listLibrosAbiertos(tx: Prisma.TransactionClient, tenantId: string): Promise<LibroAbierto[]> {
  const rows = await tx.libroRubricado.findMany({ where: { tenantId, fechaCierre: null }, select: { id: true, tipo: true }, orderBy: { tipo: "asc" } });
  return rows.map((r) => ({ id: r.id, tipo: r.tipo }));
}

/** `fsj.verificar_cadena`: first broken `numero_correlativo`, or `null` if intact. */
export async function verificarCadenaLibro(tx: Prisma.TransactionClient, tenantId: string, libroId: string): Promise<string | null> {
  const rows = await tx.$queryRaw<{ quiebre: string | null }[]>`
    SELECT fsj.verificar_cadena(${tenantId}::uuid, ${libroId}::uuid)::text AS quiebre
  `;
  return rows[0]?.quiebre ?? null;
}

export interface AsientoParaRectificar {
  id: string;
  origen: OrigenAsiento;
  estado: EstadoAsiento;
  cierreDiarioId: string | null;
  numeroCorrelativo: string;
  preparacionId: string | null;
  recetaId: string | null;
  pacienteTexto: string;
  medicoTexto: string;
  formulaTexto: string;
  /** INV-L19 pre-check; DB partial unique index is the real backstop. */
  tieneRectificativo: boolean;
}

export async function getAsientoParaRectificar(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<AsientoParaRectificar | null> {
  const row = await tx.asientoRecetario.findUnique({
    where: { id, tenantId },
    select: {
      id: true,
      origen: true,
      estado: true,
      cierreDiarioId: true,
      numeroCorrelativo: true,
      preparacionId: true,
      recetaId: true,
      pacienteTexto: true,
      medicoTexto: true,
      formulaTexto: true,
      rectificativos: { select: { id: true }, take: 1 },
    },
  });
  if (!row) return null;
  const { rectificativos, ...rest } = row;
  return { ...rest, numeroCorrelativo: row.numeroCorrelativo.toString(), tieneRectificativo: rectificativos.length > 0 };
}

export interface InsertRectificativoInput {
  tenantId: string;
  asientoOriginalId: string;
  pacienteTexto: string;
  medicoTexto: string;
  formulaTexto: string;
  registradoPorId: string;
}

/** Inserts a RECTIFICATIVO asiento (no detalle lines; snapshot copied from original). Trigger assigns libro, número, fecha, and hashes. */
export async function insertAsientoRectificativo(tx: Prisma.TransactionClient, input: InsertRectificativoInput): Promise<{ id: string; numeroCorrelativo: string }> {
  const asiento = await tx.asientoRecetario.create({
    data: {
      tenantId: input.tenantId,
      libroId: PLACEHOLDER_UUID,
      numeroCorrelativo: BigInt(0),
      fechaAsiento: PLACEHOLDER_DATE,
      origen: "RECTIFICATIVO",
      asientoOriginalId: input.asientoOriginalId,
      pacienteTexto: input.pacienteTexto,
      medicoTexto: input.medicoTexto,
      formulaTexto: input.formulaTexto,
      hashIntegridad: "",
      hashAnterior: "",
      registradoPorId: input.registradoPorId,
    },
    select: { id: true, numeroCorrelativo: true },
  });
  return { id: asiento.id, numeroCorrelativo: asiento.numeroCorrelativo.toString() };
}

export interface InsertRectificacionInput {
  tenantId: string;
  asientoRectificativoId: string;
  motivo: string;
  autorizadoPorId: string;
  registradoPorId: string;
}

/** Authorization record required by INV-L21 for the RECTIFICATIVO row, in the same transaction. */
export async function insertRectificacionAsiento(tx: Prisma.TransactionClient, input: InsertRectificacionInput): Promise<{ id: string }> {
  return tx.rectificacionAsiento.create({
    data: {
      tenantId: input.tenantId,
      asientoRectificativoId: input.asientoRectificativoId,
      motivo: input.motivo,
      autorizadoPorId: input.autorizadoPorId,
      registradoPorId: input.registradoPorId,
    },
    select: { id: true },
  });
}
