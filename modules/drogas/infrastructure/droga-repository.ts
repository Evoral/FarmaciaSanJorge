/**
 * Prisma-backed access to `fsj.droga`. DB enforces `es_controlada = (tipo_control <> 'NINGUNO')`,
 * vigente-name/synonym uniqueness (INV-DRG-002), and no-delete (INV-F03); `tenantId` is filtered explicitly alongside RLS.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { ClaseDroga as PrismaClaseDroga, TipoControl as PrismaTipoControl } from "@/generated/prisma/enums";
import { dec } from "@/shared/decimal";
import { buscarDrogasPorTexto, listSinonimosVigentes } from "@/shared/db/busqueda-droga";
import type { ConflictoNombreDroga } from "../domain/sinonimo";

// Stock (fsj.v_stock_droga): plain SQL view, not a Prisma model; never sum partida.cantidad_disponible in app code.

/** drogaId -> physical (`disponible`) and active (`activo`) stock. */
async function loadStockPorDroga(tx: Prisma.TransactionClient, tenantId: string): Promise<Map<string, { disponible: string; activo: string }>> {
  const rows = await tx.$queryRaw<{ droga_id: string; stock_disponible: string; stock_activo: string }[]>`
    SELECT droga_id, stock_disponible::text, stock_activo::text FROM fsj.v_stock_droga WHERE tenant_id = ${tenantId}::uuid
  `;
  return new Map(rows.map((row) => [row.droga_id, { disponible: row.stock_disponible, activo: row.stock_activo }]));
}

export interface ListDrogasFilter {
  tenantId: string;
  search?: string;
  soloControladas?: boolean;
  clase?: PrismaClaseDroga;
  /** `true` = only drogas where `stock_activo < stock_minimo`. */
  bajoMinimo?: boolean;
  soloVigentes?: boolean;
  page: number;
  pageSize: number;
}

export interface DrogaListItem {
  id: string;
  nombre: string;
  unidadBaseId: string;
  unidadBaseSimbolo: string;
  esControlada: boolean;
  tipoControl: PrismaTipoControl;
  clase: PrismaClaseDroga;
  stockMinimo: string;
  stockDisponible: string;
  /** Active stock (`stock_activo`), compared against `stock_minimo`. */
  stockActivo: string;
  fechaBaja: Date | null;
  motivoBaja: string | null;
  /** Vigente synonyms, as typed (openspec/specs/sinonimos-droga/spec.md). */
  sinonimos: string[];
  /** Synonym the search matched when the name itself did not. */
  sinonimoCoincidente: string | null;
}

export interface ListDrogasResult {
  items: DrogaListItem[];
  total: number;
  page: number;
  pageSize: number;
}

function buildWhere(filter: ListDrogasFilter, coincidencias: Map<string, string | null> | null): Prisma.DrogaWhereInput {
  const where: Prisma.DrogaWhereInput = { tenantId: filter.tenantId };

  if (coincidencias) where.id = { in: [...coincidencias.keys()] };
  if (filter.soloControladas === true) where.esControlada = true;
  if (filter.clase) where.clase = filter.clase;
  if (filter.soloVigentes === true) where.fechaBaja = null;
  else if (filter.soloVigentes === false) where.fechaBaja = { not: null };

  return where;
}

/**
 * `bajoMinimo` cannot be filtered in Prisma because stock lives in `v_stock_droga`, so it loads matching rows, joins
 * stock, and paginates in memory (acceptable at pharmacy catalog scale).
 */
export async function listDrogas(tx: Prisma.TransactionClient, filter: ListDrogasFilter): Promise<ListDrogasResult> {
  const search = filter.search?.trim() ?? "";
  // Name or vigente synonym, accent-insensitive (openspec/specs/sinonimos-droga/spec.md).
  const coincidencias = search.length > 0 ? await buscarDrogasPorTexto(tx, filter.tenantId, search) : null;
  const where = buildWhere(filter, coincidencias);
  const stock = await loadStockPorDroga(tx, filter.tenantId);
  const extras = async (ids: string[]) => {
    const sinonimos = await listSinonimosVigentes(tx, filter.tenantId, ids);
    return (id: string) => ({ sinonimos: sinonimos.get(id) ?? [], sinonimoCoincidente: coincidencias?.get(id) ?? null });
  };

  if (filter.bajoMinimo === true) {
    const rows = await tx.droga.findMany({
      where,
      orderBy: [{ nombre: "asc" }],
      select: { id: true, nombre: true, unidadBaseId: true, esControlada: true, tipoControl: true, clase: true, stockMinimo: true, fechaBaja: true, motivoBaja: true, unidadBase: { select: { simbolo: true } } },
    });
    const withStock = rows
      // Stock mínimo is compared against active stock (lotes-elaborados).
      .map((row) => ({ row, activo: dec(stock.get(row.id)?.activo ?? "0") }))
      .filter(({ row, activo }) => activo.lessThan(dec(row.stockMinimo.toString())));

    const total = withStock.length;
    const skip = (filter.page - 1) * filter.pageSize;
    const page = withStock.slice(skip, skip + filter.pageSize);
    const extrasDe = await extras(page.map(({ row }) => row.id));

    return {
      items: page.map(({ row }) => ({
        id: row.id,
        nombre: row.nombre,
        unidadBaseId: row.unidadBaseId,
        unidadBaseSimbolo: row.unidadBase.simbolo,
        esControlada: row.esControlada,
        tipoControl: row.tipoControl,
        clase: row.clase,
        stockMinimo: row.stockMinimo.toString(),
        stockDisponible: stock.get(row.id)?.disponible ?? "0",
        stockActivo: stock.get(row.id)?.activo ?? "0",
        fechaBaja: row.fechaBaja,
        motivoBaja: row.motivoBaja,
        ...extrasDe(row.id),
      })),
      total,
      page: filter.page,
      pageSize: filter.pageSize,
    };
  }

  const skip = (filter.page - 1) * filter.pageSize;
  const total = await tx.droga.count({ where });
  const rows = await tx.droga.findMany({
    where,
    orderBy: [{ nombre: "asc" }],
    skip,
    take: filter.pageSize,
    select: { id: true, nombre: true, unidadBaseId: true, esControlada: true, tipoControl: true, clase: true, stockMinimo: true, fechaBaja: true, motivoBaja: true, unidadBase: { select: { simbolo: true } } },
  });
  const extrasDe = await extras(rows.map((row) => row.id));

  return {
    items: rows.map((row) => ({
      id: row.id,
      nombre: row.nombre,
      unidadBaseId: row.unidadBaseId,
      unidadBaseSimbolo: row.unidadBase.simbolo,
      esControlada: row.esControlada,
      tipoControl: row.tipoControl,
      clase: row.clase,
      stockMinimo: row.stockMinimo.toString(),
      stockDisponible: stock.get(row.id)?.disponible ?? "0",
        stockActivo: stock.get(row.id)?.activo ?? "0",
      fechaBaja: row.fechaBaja,
      motivoBaja: row.motivoBaja,
      ...extrasDe(row.id),
    })),
    total,
    page: filter.page,
    pageSize: filter.pageSize,
  };
}

export interface DrogaParaAccion {
  id: string;
  nombre: string;
  unidadBaseId: string;
  densidad: string | null;
  esControlada: boolean;
  tipoControl: PrismaTipoControl;
  clase: PrismaClaseDroga;
  stockMinimo: string;
  sugerirDilucion: boolean;
  /** Accepts U.I. in recetas and U.I./g partidas. */
  seDosificaEnUi: boolean;
  /** Its partidas may declare potencia above 100 %. */
  admiteConcentracion: boolean;
  fechaBaja: Date | null;
  motivoBaja: string | null;
}

export async function getDrogaParaAccion(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<DrogaParaAccion | null> {
  const row = await tx.droga.findUnique({
    where: { id, tenantId },
    select: { id: true, nombre: true, unidadBaseId: true, densidad: true, esControlada: true, tipoControl: true, clase: true, stockMinimo: true, sugerirDilucion: true, seDosificaEnUi: true, admiteConcentracion: true, fechaBaja: true, motivoBaja: true },
  });
  if (!row) return null;
  return { ...row, densidad: row.densidad?.toString() ?? null, stockMinimo: row.stockMinimo.toString() };
}

/**
 * Returns who holds `nombre` in the tenant via `fsj.normalizar_nombre` (vigente droga excluding `excludeId`, or any
 * vigente synonym), prioritizing drogas first. Pre-DB check before DB constraints
 * (`uq_droga_nombre_normalizado_vigente`, `uq_droga_alias_vigente`, INV-DRG-002) reject it.
 */
export async function existeNombreVigente(tx: Prisma.TransactionClient, tenantId: string, nombre: string, excludeId?: string): Promise<ConflictoNombreDroga | null> {
  const excluir = excludeId ?? null;
  const rows = await tx.$queryRaw<{ tipo: "droga" | "sinonimo"; droga_id: string; droga_nombre: string; sinonimo: string | null }[]>`
    SELECT tipo, droga_id, droga_nombre, sinonimo FROM (
      SELECT 1 AS orden, 'droga' AS tipo, d.id AS droga_id, d.nombre::text AS droga_nombre, NULL::text AS sinonimo
      FROM fsj.droga d
      WHERE d.tenant_id = ${tenantId}::uuid
        AND d.fecha_baja IS NULL
        AND fsj.normalizar_nombre(d.nombre) = fsj.normalizar_nombre(${nombre}::text)
        AND (${excluir}::uuid IS NULL OR d.id <> ${excluir}::uuid)
      UNION ALL
      SELECT 2, 'sinonimo', d.id, d.nombre::text, a.texto
      FROM fsj.droga_alias a
      JOIN fsj.droga d ON d.tenant_id = a.tenant_id AND d.id = a.droga_id
      WHERE a.tenant_id = ${tenantId}::uuid
        AND a.fecha_baja IS NULL
        AND fsj.normalizar_nombre(a.alias_normalizado) = fsj.normalizar_nombre(${nombre}::text)
    ) t
    ORDER BY orden
    LIMIT 1
  `;
  const row = rows[0];
  if (!row) return null;
  return row.tipo === "droga"
    ? { tipo: "droga", drogaId: row.droga_id, drogaNombre: row.droga_nombre }
    : { tipo: "sinonimo", drogaId: row.droga_id, drogaNombre: row.droga_nombre, sinonimo: row.sinonimo ?? "" };
}

export async function tieneAlgunaPartida(tx: Prisma.TransactionClient, tenantId: string, drogaId: string): Promise<boolean> {
  const row = await tx.partida.findFirst({ where: { tenantId, drogaId }, select: { id: true } });
  return row !== null;
}

/** `se_dosifica_en_ui` cannot be unset while a U.I. partida has `cantidad_disponible > 0`. */
export async function tienePartidaUiConStock(tx: Prisma.TransactionClient, tenantId: string, drogaId: string): Promise<boolean> {
  const row = await tx.partida.findFirst({
    where: { tenantId, drogaId, actividadDeclarada: { not: null }, cantidadDisponible: { gt: 0 } },
    select: { id: true },
  });
  return row !== null;
}

/** `admite_concentracion` cannot be unset while a partida above 100 % has `cantidad_disponible > 0`. */
export async function tienePartidaConcentradaConStock(tx: Prisma.TransactionClient, tenantId: string, drogaId: string): Promise<boolean> {
  const row = await tx.partida.findFirst({
    where: { tenantId, drogaId, potenciaDeclarada: { gt: 100 }, cantidadDisponible: { gt: 0 } },
    select: { id: true },
  });
  return row !== null;
}

/**
 * Locks the droga row `FOR UPDATE` before reading its state so `tieneAlgunaPartida` is not stale under concurrent
 * partida inserts (paired with DB trigger `trg_droga_validar_clasificacion_inmutable`).
 */
export async function lockDrogaParaAccion(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.droga WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE
  `;
  return rows.length === 1;
}

export interface NuevaDrogaInput {
  tenantId: string;
  nombre: string;
  unidadBaseId: string;
  esControlada: boolean;
  tipoControl: PrismaTipoControl;
  clase: PrismaClaseDroga;
  stockMinimo: string;
  sugerirDilucion: boolean;
  seDosificaEnUi: boolean;
  admiteConcentracion: boolean;
}

export async function insertDroga(tx: Prisma.TransactionClient, input: NuevaDrogaInput): Promise<{ id: string }> {
  return tx.droga.create({
    data: {
      tenantId: input.tenantId,
      nombre: input.nombre,
      unidadBaseId: input.unidadBaseId,
      esControlada: input.esControlada,
      tipoControl: input.tipoControl,
      clase: input.clase,
      stockMinimo: input.stockMinimo,
      sugerirDilucion: input.sugerirDilucion,
      seDosificaEnUi: input.seDosificaEnUi,
      admiteConcentracion: input.admiteConcentracion,
    },
    select: { id: true },
  });
}

export interface EditarDrogaInput {
  id: string;
  nombre: string;
  stockMinimo: string;
  clase: PrismaClaseDroga;
  sugerirDilucion?: boolean;
  seDosificaEnUi?: boolean;
  admiteConcentracion?: boolean;
  /** Present only when classification is still mutable (no partidas yet). */
  clasificacion?: { unidadBaseId: string; esControlada: boolean; tipoControl: PrismaTipoControl };
}

export interface EditarDrogaVersion {
  nombre: string;
  unidadBaseId: string;
  esControlada: boolean;
  tipoControl: PrismaTipoControl;
  clase: PrismaClaseDroga;
  stockMinimo: string;
}

export async function updateDrogaDatos(tx: Prisma.TransactionClient, tenantId: string, input: EditarDrogaInput, version: EditarDrogaVersion): Promise<boolean> {
  const result = await tx.droga.updateMany({
    where: {
      id: input.id,
      tenantId,
      nombre: version.nombre,
      unidadBaseId: version.unidadBaseId,
      esControlada: version.esControlada,
      tipoControl: version.tipoControl,
      clase: version.clase,
      stockMinimo: version.stockMinimo,
    },
    data: {
      nombre: input.nombre,
      clase: input.clase,
      stockMinimo: input.stockMinimo,
      ...(input.sugerirDilucion !== undefined ? { sugerirDilucion: input.sugerirDilucion } : {}),
      ...(input.seDosificaEnUi !== undefined ? { seDosificaEnUi: input.seDosificaEnUi } : {}),
      ...(input.admiteConcentracion !== undefined ? { admiteConcentracion: input.admiteConcentracion } : {}),
      ...(input.clasificacion
        ? { unidadBaseId: input.clasificacion.unidadBaseId, esControlada: input.clasificacion.esControlada, tipoControl: input.clasificacion.tipoControl }
        : {}),
    },
  });
  return result.count === 1;
}

export interface CambiarBajaDrogaInput {
  tenantId: string;
  id: string;
  fechaBaja: Date | null;
  motivoBaja: string | null;
}

export async function cambiarBajaDroga(tx: Prisma.TransactionClient, input: CambiarBajaDrogaInput): Promise<void> {
  await tx.droga.update({
    where: { id: input.id, tenantId: input.tenantId },
    data: { fechaBaja: input.fechaBaja, motivoBaja: input.motivoBaja },
  });
}

export interface UnidadOpcion {
  id: string;
  nombre: string;
  simbolo: string;
  tipoMagnitud: string;
  factorABase?: string;
}

export async function listUnidadesVigentes(tx: Prisma.TransactionClient): Promise<UnidadOpcion[]> {
  const rows = await tx.unidadMedida.findMany({
    where: { fechaBaja: null },
    orderBy: [{ tipoMagnitud: "asc" }, { nombre: "asc" }],
    select: { id: true, nombre: true, simbolo: true, tipoMagnitud: true, factorABase: true },
  });
  return rows.map((r) => ({
    id: r.id,
    nombre: r.nombre,
    simbolo: r.simbolo,
    tipoMagnitud: r.tipoMagnitud,
    factorABase: r.factorABase.toString(),
  }));
}

export interface DrogaOpcion {
  id: string;
  nombre: string;
  unidadBaseId: string;
  /** `tipo_magnitud` of the unidad base, so unit pickers only offer convertible units. */
  tipoMagnitud: string;
  /** Símbolo of the unidad base: the unit a fórmula component's quantity is typed in. */
  unidadBaseSimbolo: string;
  clase: PrismaClaseDroga;
  /** True when recetas and partidas can use U.I. for this droga. */
  seDosificaEnUi: boolean;
  /** Its partidas may declare potencia above 100 %. */
  admiteConcentracion: boolean;
  /** Vigente synonyms, as typed (openspec/specs/sinonimos-droga/spec.md). */
  sinonimos: string[];
}

export async function listDrogasOpciones(tx: Prisma.TransactionClient, tenantId: string): Promise<DrogaOpcion[]> {
  const rows = await tx.droga.findMany({
    where: { tenantId, fechaBaja: null },
    orderBy: [{ nombre: "asc" }],
    select: { id: true, nombre: true, unidadBaseId: true, clase: true, seDosificaEnUi: true, admiteConcentracion: true, unidadBase: { select: { tipoMagnitud: true, simbolo: true } } },
  });
  const sinonimos = await listSinonimosVigentes(tx, tenantId);
  return rows.map((row) => ({
    id: row.id,
    nombre: row.nombre,
    unidadBaseId: row.unidadBaseId,
    tipoMagnitud: row.unidadBase.tipoMagnitud,
    unidadBaseSimbolo: row.unidadBase.simbolo,
    clase: row.clase,
    seDosificaEnUi: row.seDosificaEnUi,
    admiteConcentracion: row.admiteConcentracion,
    sinonimos: sinonimos.get(row.id) ?? [],
  }));
}

/** unidad id -> "nombre (simbolo)" for audit rows; global catalog (no tenant filter, includes baja). */
export async function getEtiquetasUnidades(tx: Prisma.TransactionClient, unidadIds: string[]): Promise<Map<string, string>> {
  const rows = await tx.unidadMedida.findMany({ where: { id: { in: [...new Set(unidadIds)] } }, select: { id: true, nombre: true, simbolo: true } });
  return new Map(rows.map((u) => [u.id, `${u.nombre} (${u.simbolo})`]));
}
