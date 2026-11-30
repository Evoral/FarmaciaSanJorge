/**
 * Prisma/SQL repository for `preparaciones`. Runs inside an open tenant transaction (`tx`).
 * Placeholder values (`PLACEHOLDER_UUID`, `PLACEHOLDER_DATE`, `0n`, `""`) are overwritten by `BEFORE INSERT`
 * DB triggers (Postgres validates NOT NULL/CHECK against the final row after BEFORE triggers run).
 */
import { listSinonimosVigentes } from "@/shared/db/busqueda-droga";
import { buscarPersonasPorNombre } from "@/shared/db/busqueda-persona";
import { ETIQUETA_ELABORADO_EN_FARMACIA, ETIQUETA_SIN_PROVEEDOR } from "@/shared/labels/enum-labels";
import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import type { ClaseDroga, EstadoPreparacion, EstadoReceta, TipoInsumo, TipoMovimientoContralor } from "@/generated/prisma/enums";
import { jornadaDe, rangoDeJornadas } from "@/shared/time/jornada";
import { mismaMagnitud, type UnidadDeConversion } from "@/shared/decimal/convertir-unidad";
import { formatNumero, type UnidadFormato } from "@/shared/format/cantidad";
import { ordenarComponentes } from "@/modules/elaboracion/domain/orden-componentes";
import type { ModoExpresion } from "@/modules/recetas/domain/receta";
import type { DatosEtiqueta } from "../domain/etiqueta";
import type { ItemPrescripto } from "../domain/formula-prescripcion";
import { textoDesglosePorUnidad, unidadesDelItem, type ItemDosificable } from "../domain/excipiente-por-unidad";
import { parseMesesVencimientoPreparado, type TipoVencimientoPreparado } from "../domain/vencimiento";
import { simboloParaMostrar } from "@/modules/elaboracion/domain/concentracion";

const PLACEHOLDER_UUID = "00000000-0000-0000-0000-000000000000";
const PLACEHOLDER_DATE = new Date(0);

export async function jornadaActualTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const rows = await tx.$queryRaw<{ jornada: string }[]>`
    SELECT fsj.jornada_actual(${tenantId}::uuid)::text AS jornada
  `;
  if (!rows[0]) throw new Error(`jornadaActualTenant: no row for tenant ${tenantId}`);
  return rows[0].jornada;
}

export interface FichaParaIniciar {
  id: string;
  version: number;
  itemRecetaId: string;
  recetaId: string;
  recetaNumeroInterno: string;
  recetaEstado: EstadoReceta;
}

/**
 * Uses `pg_advisory_xact_lock` instead of `SELECT ... FOR UPDATE` because `fsj_app` has UPDATE revoked on
 * `fsj.ficha_tecnica` (Postgres requires UPDATE privilege for `FOR UPDATE`, which fails with 42501).
 */
export async function lockFichaTecnicaParaIniciar(tx: Prisma.TransactionClient, tenantId: string, fichaTecnicaId: string): Promise<boolean> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('ficha_tecnica:' || ${tenantId} || ':' || ${fichaTecnicaId}, 0))`;
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.ficha_tecnica WHERE id = ${fichaTecnicaId}::uuid AND tenant_id = ${tenantId}::uuid
  `;
  return rows.length === 1;
}

export async function getFichaParaIniciar(tx: Prisma.TransactionClient, tenantId: string, fichaTecnicaId: string): Promise<FichaParaIniciar | null> {
  const ficha = await tx.fichaTecnica.findUnique({
    where: { id: fichaTecnicaId, tenantId },
    select: { id: true, version: true, itemRecetaId: true, itemReceta: { select: { recetaId: true, receta: { select: { estado: true, numeroInterno: true } } } } },
  });
  if (!ficha) return null;
  return {
    id: ficha.id,
    version: ficha.version,
    itemRecetaId: ficha.itemRecetaId,
    recetaId: ficha.itemReceta.recetaId,
    recetaNumeroInterno: ficha.itemReceta.receta.numeroInterno.toString(),
    recetaEstado: ficha.itemReceta.receta.estado,
  };
}

export async function getPreparacionActivaDeFicha(
  tx: Prisma.TransactionClient,
  tenantId: string,
  fichaTecnicaId: string,
): Promise<{ id: string; estado: EstadoPreparacion } | null> {
  return tx.preparacion.findFirst({
    where: { tenantId, fichaTecnicaId, estado: { not: "DESCARTADA" } },
    select: { id: true, estado: true },
  });
}

/** Live preparación (INICIADA or CONFIRMADA) on any ficha version (R19, `uq_preparacion_item_viva`). Call after locking receta/ítem. */
export async function getPreparacionVivaDeItem(
  tx: Prisma.TransactionClient,
  tenantId: string,
  itemRecetaId: string,
): Promise<{ id: string; estado: EstadoPreparacion } | null> {
  return tx.preparacion.findFirst({
    where: { tenantId, itemRecetaId, estado: { in: ["INICIADA", "CONFIRMADA"] } },
    select: { id: true, estado: true },
  });
}

/** Locks `item_receta` `FOR UPDATE` (after receta lock) to serialize with `fichas.generar` between version check and INSERT. */
export async function lockItemRecetaParaReserva(tx: Prisma.TransactionClient, tenantId: string, itemRecetaId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.item_receta WHERE id = ${itemRecetaId}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE
  `;
  return rows.length === 1;
}

export async function getUltimaFichaDeItem(tx: Prisma.TransactionClient, tenantId: string, itemRecetaId: string): Promise<{ id: string; version: number } | null> {
  return tx.fichaTecnica.findFirst({ where: { tenantId, itemRecetaId }, orderBy: { version: "desc" }, select: { id: true, version: true } });
}

export async function insertPreparacion(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; fichaTecnicaId: string; iniciadaPorId: string },
): Promise<{ id: string }> {
  return tx.preparacion.create({
    data: {
      tenantId: input.tenantId,
      fichaTecnicaId: input.fichaTecnicaId,
      // Overwritten by BEFORE INSERT trigger.
      itemRecetaId: PLACEHOLDER_UUID,
      iniciadaPorId: input.iniciadaPorId,
    },
    select: { id: true },
  });
}

export interface PreparacionParaAccion {
  id: string;
  fichaTecnicaId: string;
  itemRecetaId: string;
  estado: EstadoPreparacion;
}

export async function lockPreparacionParaAccion(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.preparacion WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE
  `;
  return rows.length === 1;
}

/** Locks all preparaciones in deterministic id order in one statement. */
export async function lockPreparacionesParaAccion(tx: Prisma.TransactionClient, tenantId: string, ids: readonly string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.preparacion
    WHERE tenant_id = ${tenantId}::uuid AND id = ANY(${ids as string[]}::uuid[])
    ORDER BY id ASC
    FOR UPDATE
  `;
  return rows.map((r) => r.id);
}

/** Same relation order as `getRecetaDeToma` ("Ítem N", since `item_receta` has no order column); `null` if receta missing. */
export async function listItemIdsDeReceta(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<string[] | null> {
  const receta = await tx.receta.findUnique({ where: { id: recetaId, tenantId }, select: { items: { select: { id: true } } } });
  return receta ? receta.items.map((i) => i.id) : null;
}

export interface PreparacionVivaDeItem {
  id: string;
  itemRecetaId: string;
  estado: EstadoPreparacion;
  etiquetaId: string | null;
}

export async function listPreparacionesVivasDeItems(tx: Prisma.TransactionClient, tenantId: string, itemIds: readonly string[]): Promise<PreparacionVivaDeItem[]> {
  if (itemIds.length === 0) return [];
  const rows = await tx.preparacion.findMany({
    where: { tenantId, itemRecetaId: { in: [...itemIds] }, estado: { in: ["INICIADA", "CONFIRMADA"] } },
    select: { id: true, itemRecetaId: true, estado: true, etiqueta: { select: { id: true } } },
  });
  return rows.map((r) => ({ id: r.id, itemRecetaId: r.itemRecetaId, estado: r.estado, etiquetaId: r.etiqueta?.id ?? null }));
}

export async function getPreparacionParaAccion(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<PreparacionParaAccion | null> {
  return tx.preparacion.findUnique({
    where: { id, tenantId },
    select: { id: true, fichaTecnicaId: true, itemRecetaId: true, estado: true },
  });
}

export async function updatePreparacionDescartada(
  tx: Prisma.TransactionClient,
  tenantId: string,
  id: string,
  input: { motivoDescarte: string; descartadaPorId: string },
): Promise<void> {
  await tx.preparacion.update({
    where: { id, tenantId },
    data: { estado: "DESCARTADA", motivoDescarte: input.motivoDescarte, descartadaPorId: input.descartadaPorId, descartadaEn: new Date() },
  });
}

export async function lockRecetaParaTransicion(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.receta WHERE id = ${recetaId}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE
  `;
  return rows.length === 1;
}

export async function getRecetaEstado(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<EstadoReceta | null> {
  const receta = await tx.receta.findUnique({ where: { id: recetaId, tenantId }, select: { estado: true } });
  return receta?.estado ?? null;
}

export async function updateRecetaEstado(tx: Prisma.TransactionClient, tenantId: string, recetaId: string, estado: EstadoReceta): Promise<void> {
  await tx.receta.update({ where: { id: recetaId, tenantId }, data: { estado } });
}

/** Raw SQL because `ItemReceta` has no `preparaciones` back-relation in Prisma; drives EN_PREPARACION -> PREPARADA (INV-P03.4). */
export async function todosLosItemsConfirmados(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ total: number; confirmados: number }[]>`
    SELECT
      (SELECT count(*)::int FROM fsj.item_receta WHERE tenant_id = ${tenantId}::uuid AND receta_id = ${recetaId}::uuid) AS total,
      (SELECT count(DISTINCT p.item_receta_id)::int FROM fsj.preparacion p
        WHERE p.tenant_id = ${tenantId}::uuid AND p.estado = 'CONFIRMADA'
        AND p.item_receta_id IN (SELECT id FROM fsj.item_receta WHERE tenant_id = ${tenantId}::uuid AND receta_id = ${recetaId}::uuid)
      ) AS confirmados
  `;
  const row = rows[0];
  if (!row) return false;
  return row.total > 0 && row.total === row.confirmados;
}

export interface LineaParaPantalla {
  id: string;
  drogaId: string;
  drogaNombre: string;
  cantidadAPesar: string | null;
  unidadMedidaId: string;
  unidadSimbolo: string;
  unidad: UnidadDeConversion;
  unidadStock: UnidadDeConversion & { id: string; simbolo: string };
  esEnraseManual: boolean;
  /** Reference prescription when the línea's unit cannot convert to stock's (weighed manually in stock unit, openspec/specs/pesada-real/spec.md). */
  cantidadPrescripta: { cantidad: string; simbolo: string } | null;
  orden: number;
  sugerirDilucion?: boolean;
  seDosificaEnUi?: boolean;
}

export async function getLineasParaPreparacion(tx: Prisma.TransactionClient, tenantId: string, fichaTecnicaId: string): Promise<LineaParaPantalla[]> {
  const rows = await tx.lineaPesaje.findMany({
    where: { tenantId, fichaTecnicaId },
    orderBy: { orden: "asc" },
    select: {
      id: true,
      drogaId: true,
      drogaNombre: true,
      cantidadAPesar: true,
      unidadMedidaId: true,
      esEnraseManual: true,
      orden: true,
      unidadMedida: { select: { simbolo: true, factorABase: true, tipoMagnitud: true } },
      droga: { select: { sugerirDilucion: true, seDosificaEnUi: true, unidadBase: { select: { id: true, simbolo: true, factorABase: true, tipoMagnitud: true } } } },
    },
  });
  return rows.map((r) => {
    const unidadStock = {
      id: r.droga.unidadBase.id,
      simbolo: r.droga.unidadBase.simbolo,
      factorABase: r.droga.unidadBase.factorABase.toString(),
      tipoMagnitud: r.droga.unidadBase.tipoMagnitud,
    };
    const linea: LineaParaPantalla = {
      id: r.id,
      drogaId: r.drogaId,
      drogaNombre: r.drogaNombre,
      cantidadAPesar: r.cantidadAPesar ? r.cantidadAPesar.toString() : null,
      unidadMedidaId: r.unidadMedidaId,
      unidadSimbolo: r.unidadMedida.simbolo,
      unidad: { factorABase: r.unidadMedida.factorABase.toString(), tipoMagnitud: r.unidadMedida.tipoMagnitud },
      unidadStock,
      esEnraseManual: r.esEnraseManual,
      cantidadPrescripta: null,
      orden: r.orden,
      sugerirDilucion: r.droga.sugerirDilucion,
      seDosificaEnUi: r.droga.seDosificaEnUi,
    };
    if (r.esEnraseManual || linea.unidad.tipoMagnitud === "ACTIVIDAD" || mismaMagnitud(linea.unidad, unidadStock)) return linea;
    // Cross-magnitude line weighed manually in stock unit (libro detalle uses physical; fórmula keeps prescription).
    return {
      ...linea,
      cantidadAPesar: null,
      unidadMedidaId: unidadStock.id,
      unidadSimbolo: unidadStock.simbolo,
      unidad: { factorABase: unidadStock.factorABase, tipoMagnitud: unidadStock.tipoMagnitud },
      esEnraseManual: true,
      cantidadPrescripta: linea.cantidadAPesar ? { cantidad: linea.cantidadAPesar, simbolo: linea.unidadSimbolo } : null,
    };
  });
}

export async function getUnidadesBaseDeDrogas(tx: Prisma.TransactionClient, tenantId: string, drogaIds: readonly string[]): Promise<Map<string, UnidadDeConversion>> {
  if (drogaIds.length === 0) return new Map();
  const rows = await tx.droga.findMany({
    where: { tenantId, id: { in: [...drogaIds] } },
    select: { id: true, unidadBase: { select: { factorABase: true, tipoMagnitud: true } } },
  });
  return new Map(rows.map((d) => [d.id, { factorABase: d.unidadBase.factorABase.toString(), tipoMagnitud: d.unidadBase.tipoMagnitud }]));
}

export async function listUnidadesFormato(tx: Prisma.TransactionClient): Promise<UnidadFormato[]> {
  const rows = await tx.unidadMedida.findMany({
    orderBy: [{ tipoMagnitud: "asc" }, { factorABase: "asc" }],
    select: { id: true, codigo: true, simbolo: true, tipoMagnitud: true, factorABase: true, esBase: true, fechaBaja: true },
  });
  return rows.map(({ fechaBaja, ...row }) => ({ ...row, factorABase: row.factorABase.toString(), vigente: fechaBaja === null }));
}

export interface PartidaElegible {
  id: string;
  lote: string;
  proveedorNombre: string;
  cantidadDisponible: string;
  unidadSimbolo: string;
  /** Vigente expiry (`fecha_vencimiento_vigente`, latest reanálisis or original), YYYY-MM-DD; `null` = no expiry. */
  fechaVencimiento: string | null;
  reanalizada: boolean;
  fechaApertura: string | null;
  potenciaDeclarada: string | null;
  actividadDeclarada?: string | null;
  esDilucion: boolean;
  nombreElaborado: string | null;
  elaborada: boolean;
}

/** `CROSS JOIN LATERAL` summing stock reserved by other INICIADA preparaciones (excludes `preparacionPropiaId`). */
function reservadoPorOtrasSql(preparacionPropiaId: string | null): Prisma.Sql {
  return Prisma.sql`CROSS JOIN LATERAL (
      SELECT coalesce(sum(rs.cantidad), 0) AS reservado
      FROM fsj.reserva_stock rs
      JOIN fsj.preparacion rp ON rp.tenant_id = rs.tenant_id AND rp.id = rs.preparacion_id
      WHERE rs.tenant_id = p.tenant_id AND rs.partida_id = p.id AND rp.estado = 'INICIADA'
        AND rs.preparacion_id IS DISTINCT FROM ${preparacionPropiaId}::uuid
    ) r`;
}

/** Loads candidate partidas with available balance in deterministic id order (`proponerReparto` filters vencidas/FEFO). */
export async function listPartidasElegiblesDroga(
  tx: Prisma.TransactionClient,
  tenantId: string,
  drogaId: string,
  preparacionPropiaId: string | null = null,
): Promise<PartidaElegible[]> {
  const rows = await tx.$queryRaw<
    {
      id: string;
      lote: string;
      proveedor_nombre: string;
      cantidad_disponible: string;
      unidad_simbolo: string;
      fecha_vencimiento: string | null;
      reanalizada: boolean;
      fecha_apertura: string | null;
      potencia_declarada: string | null;
      actividad_declarada: string | null;
      es_dilucion: boolean;
      nombre_elaborado: string | null;
      elaborada: boolean;
    }[]
  >`
    SELECT p.id, p.lote, coalesce(pr.razon_social, CASE WHEN p.origen = 'ELABORACION_PROPIA' THEN ${ETIQUETA_ELABORADO_EN_FARMACIA} ELSE ${ETIQUETA_SIN_PROVEEDOR} END) AS proveedor_nombre, (p.cantidad_disponible - r.reservado)::text AS cantidad_disponible,
      u.simbolo AS unidad_simbolo, p.fecha_vencimiento_vigente::text AS fecha_vencimiento,
      p.fecha_vencimiento_vigente IS DISTINCT FROM p.fecha_vencimiento AS reanalizada,
      p.fecha_apertura::text, p.potencia_declarada::text, p.actividad_declarada::text,
      coalesce(el.tipo = 'DILUCION', false) AS es_dilucion, el.nombre AS nombre_elaborado,
      p.origen = 'ELABORACION_PROPIA' AS elaborada
    FROM fsj.partida p
    LEFT JOIN fsj.proveedor pr ON pr.tenant_id = p.tenant_id AND pr.id = p.proveedor_id
    LEFT JOIN fsj.elaboracion_lote el ON el.tenant_id = p.tenant_id AND el.partida_id = p.id
    JOIN fsj.droga d ON d.tenant_id = p.tenant_id AND d.id = p.droga_id
    JOIN fsj.unidad_medida u ON u.id = d.unidad_base_id
    ${reservadoPorOtrasSql(preparacionPropiaId)}
    WHERE p.tenant_id = ${tenantId}::uuid AND p.droga_id = ${drogaId}::uuid AND p.cantidad_disponible - r.reservado > 0
    ORDER BY p.id ASC
  `;
  return rows.map((r) => ({
    id: r.id,
    lote: r.lote,
    proveedorNombre: r.proveedor_nombre,
    cantidadDisponible: r.cantidad_disponible,
    unidadSimbolo: r.unidad_simbolo,
    fechaVencimiento: r.fecha_vencimiento,
    reanalizada: r.reanalizada,
    fechaApertura: r.fecha_apertura,
    potenciaDeclarada: r.potencia_declarada,
    actividadDeclarada: r.actividad_declarada,
    esDilucion: r.es_dilucion,
    nombreElaborado: r.nombre_elaborado,
    elaborada: r.elaborada,
  }));
}

export interface RecetaContextoAsiento {
  recetaId: string;
  pacienteNombre: string;
  pacienteApellido: string;
  medicoNombre: string;
  medicoApellido: string;
  medicoMatricula: string;
}

export async function getRecetaContextoAsiento(tx: Prisma.TransactionClient, tenantId: string, itemRecetaId: string): Promise<RecetaContextoAsiento | null> {
  const item = await tx.itemReceta.findUnique({
    where: { id: itemRecetaId, tenantId },
    select: {
      receta: {
        select: {
          id: true,
          paciente: { select: { nombre: true, apellido: true } },
          medico: { select: { nombre: true, apellido: true, matricula: true } },
        },
      },
    },
  });
  if (!item) return null;
  return {
    recetaId: item.receta.id,
    pacienteNombre: item.receta.paciente.nombre,
    pacienteApellido: item.receta.paciente.apellido,
    medicoNombre: item.receta.medico.nombre,
    medicoApellido: item.receta.medico.apellido,
    medicoMatricula: item.receta.medico.matricula,
  };
}

/** Own minimal cross-module read; the DB's INV-C03 trigger remains the real check. */
export async function existeCierreParaJornada(tx: Prisma.TransactionClient, tenantId: string, jornada: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ exists: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM fsj.cierre_diario WHERE tenant_id = ${tenantId}::uuid AND fecha = ${jornada}::date) AS exists
  `;
  return rows[0]?.exists ?? false;
}

/** Locks every partida in `partidaIds` in id order (deadlock avoidance); missing ids are absent from the return list. */
export async function lockPartidasParaConfirmacion(tx: Prisma.TransactionClient, tenantId: string, partidaIds: readonly string[]): Promise<string[]> {
  if (partidaIds.length === 0) return [];
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.partida
    WHERE tenant_id = ${tenantId}::uuid AND id = ANY(${partidaIds as string[]}::uuid[])
    ORDER BY id ASC
    FOR UPDATE
  `;
  return rows.map((r) => r.id);
}

export interface PartidaFresca {
  id: string;
  drogaId: string;
  lote: string;
  cantidadDisponible: string;
  /** Vigente expiry (`fecha_vencimiento_vigente`), YYYY-MM-DD; `null` = no expiry. */
  fechaVencimiento: string | null;
  fechaApertura: string | null;
  potenciaDeclarada: string | null;
  actividadDeclarada?: string | null;
  elaborada: boolean;
}

/** Reads fresh balances after `lockPartidasParaConfirmacion`, excluding stock reserved by other INICIADA preparaciones. */
export async function getPartidasFrescas(
  tx: Prisma.TransactionClient,
  tenantId: string,
  partidaIds: readonly string[],
  preparacionPropiaId: string | null = null,
): Promise<PartidaFresca[]> {
  if (partidaIds.length === 0) return [];
  const rows = await tx.$queryRaw<
    {
      id: string;
      droga_id: string;
      lote: string;
      cantidad_disponible: string;
      fecha_vencimiento: string | null;
      fecha_apertura: string | null;
      potencia_declarada: string | null;
      actividad_declarada: string | null;
      elaborada: boolean;
    }[]
  >`
    SELECT p.id, p.droga_id, p.lote, greatest(p.cantidad_disponible - r.reservado, 0)::text AS cantidad_disponible,
      p.fecha_vencimiento_vigente::text AS fecha_vencimiento, p.fecha_apertura::text, p.potencia_declarada::text,
      p.actividad_declarada::text,
      p.origen = 'ELABORACION_PROPIA' AS elaborada
    FROM fsj.partida p
    ${reservadoPorOtrasSql(preparacionPropiaId)}
    WHERE p.tenant_id = ${tenantId}::uuid AND p.id = ANY(${partidaIds as string[]}::uuid[])
  `;
  return rows.map((r) => ({
    id: r.id,
    drogaId: r.droga_id,
    lote: r.lote,
    cantidadDisponible: r.cantidad_disponible,
    fechaVencimiento: r.fecha_vencimiento,
    fechaApertura: r.fecha_apertura,
    potenciaDeclarada: r.potencia_declarada,
    actividadDeclarada: r.actividad_declarada,
    elaborada: r.elaborada,
  }));
}

export interface NuevoEgresoInput {
  tenantId: string;
  partidaId: string;
  cantidad: string;
  preparacionId: string;
  lineaPesajeId: string | null;
  registradoPorId: string;
  desvioPropuesta: boolean;
  potenciaAplicada: string | null;
  actividadAplicada?: string | null;
  equivalenciaManual?: boolean;
}

export async function insertEgresoPreparacion(tx: Prisma.TransactionClient, input: NuevoEgresoInput): Promise<{ id: string }> {
  return tx.movimientoStock.create({
    data: {
      tenantId: input.tenantId,
      partidaId: input.partidaId,
      tipo: "EGRESO_PREPARACION",
      cantidad: input.cantidad,
      preparacionId: input.preparacionId,
      lineaPesajeId: input.lineaPesajeId,
      registradoPorId: input.registradoPorId,
      desvioPropuesta: input.desvioPropuesta,
      potenciaAplicada: input.potenciaAplicada,
      actividadAplicada: input.actividadAplicada ?? null,
      equivalenciaManual: input.equivalenciaManual ?? false,
    },
    select: { id: true },
  });
}

export interface ReservaDePreparacion {
  lineaPesajeId: string;
  partidaId: string;
  /** Physical, in the droga's unidad base; `"0"` = chosen but not needed by the split. */
  cantidad: string;
  cantidadManual: string | null;
  equivalenciaManual?: boolean;
  motivoAperturaAdicional: string | null;
  cantidadReal: string | null;
  pesadaAutorizadaPorId: string | null;
}

export async function insertReservas(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; preparacionId: string; reservadaPorId: string; reservas: readonly ReservaDePreparacion[] },
): Promise<void> {
  await tx.reservaStock.createMany({
    data: input.reservas.map((r) => ({
      tenantId: input.tenantId,
      preparacionId: input.preparacionId,
      lineaPesajeId: r.lineaPesajeId,
      partidaId: r.partidaId,
      cantidad: r.cantidad,
      cantidadManual: r.cantidadManual,
      equivalenciaManual: r.equivalenciaManual ?? false,
      motivoAperturaAdicional: r.motivoAperturaAdicional,
      cantidadReal: r.cantidadReal,
      pesadaAutorizadaPorId: r.pesadaAutorizadaPorId,
      reservadaPorId: input.reservadaPorId,
    })),
  });
}

/** Line-based reservas for a preparación (line-less excipiente/insumo reservas are in `listReservasSinLinea`). */
export async function listReservasDePreparacion(tx: Prisma.TransactionClient, tenantId: string, preparacionId: string): Promise<ReservaDePreparacion[]> {
  const rows = await tx.reservaStock.findMany({
    where: { tenantId, preparacionId, lineaPesajeId: { not: null } },
    orderBy: [{ lineaPesajeId: "asc" }, { partidaId: "asc" }],
    select: { lineaPesajeId: true, partidaId: true, cantidad: true, cantidadManual: true, equivalenciaManual: true, motivoAperturaAdicional: true, cantidadReal: true, pesadaAutorizadaPorId: true },
  });
  return rows.map((r) => ({
    lineaPesajeId: r.lineaPesajeId!,
    partidaId: r.partidaId,
    cantidad: r.cantidad.toString(),
    cantidadManual: r.cantidadManual ? r.cantidadManual.toString() : null,
    equivalenciaManual: r.equivalenciaManual,
    motivoAperturaAdicional: r.motivoAperturaAdicional,
    cantidadReal: r.cantidadReal ? r.cantidadReal.toString() : null,
    pesadaAutorizadaPorId: r.pesadaAutorizadaPorId,
  }));
}

export async function listDrogasEquivalenciaManualDePreparacion(
  tx: Prisma.TransactionClient,
  tenantId: string,
  preparacionId: string,
  estado: string,
): Promise<string[]> {
  if (estado === "INICIADA") {
    const rows = await tx.$queryRaw<{ droga_nombre: string }[]>`
      SELECT DISTINCT coalesce(l.droga_nombre, d.nombre::text) AS droga_nombre
      FROM fsj.reserva_stock rs
      LEFT JOIN fsj.linea_pesaje l ON l.tenant_id = rs.tenant_id AND l.id = rs.linea_pesaje_id
      JOIN fsj.partida p ON p.tenant_id = rs.tenant_id AND p.id = rs.partida_id
      JOIN fsj.droga d ON d.tenant_id = p.tenant_id AND d.id = p.droga_id
      WHERE rs.tenant_id = ${tenantId}::uuid AND rs.preparacion_id = ${preparacionId}::uuid AND rs.equivalencia_manual = true
      ORDER BY droga_nombre ASC
    `;
    return rows.map((r) => r.droga_nombre);
  }
  const rows = await tx.$queryRaw<{ droga_nombre: string }[]>`
    SELECT DISTINCT coalesce(l.droga_nombre, d.nombre::text) AS droga_nombre
    FROM fsj.movimiento_stock m
    LEFT JOIN fsj.linea_pesaje l ON l.tenant_id = m.tenant_id AND l.id = m.linea_pesaje_id
    JOIN fsj.partida p ON p.tenant_id = m.tenant_id AND p.id = m.partida_id
    JOIN fsj.droga d ON d.tenant_id = p.tenant_id AND d.id = p.droga_id
    WHERE m.tenant_id = ${tenantId}::uuid AND m.preparacion_id = ${preparacionId}::uuid
      AND m.tipo = 'EGRESO_PREPARACION' AND m.equivalencia_manual = true
    ORDER BY droga_nombre ASC
  `;
  return rows.map((r) => r.droga_nombre);
}

export async function getParametrosPesadaReal(
  tx: Prisma.TransactionClient,
  tenantId: string,
): Promise<{ precisionBalanza: string; toleranciaPorcentaje: string }> {
  const rows = await tx.parametro.findMany({
    where: { tenantId, clave: { in: ["precision_balanza", "tolerancia_pesada_porcentaje"] } },
    select: { clave: true, valor: true },
  });
  const porClave = new Map(rows.map((r) => [r.clave, r.valor]));
  return {
    precisionBalanza: porClave.get("precision_balanza") ?? "0.001",
    toleranciaPorcentaje: porClave.get("tolerancia_pesada_porcentaje") ?? "5",
  };
}

export async function insertPesadaReal(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string;
    preparacionId: string;
    lineaPesajeId: string;
    cantidadEsperada: string;
    cantidadReal: string;
    margen: string;
    autorizadoPorId: string | null;
    registradoPorId: string;
  },
): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO fsj.pesada_real (tenant_id, preparacion_id, linea_pesaje_id, cantidad_esperada, cantidad_real, margen, autorizado_por_id, registrado_por_id)
    VALUES (${input.tenantId}::uuid, ${input.preparacionId}::uuid, ${input.lineaPesajeId}::uuid, ${input.cantidadEsperada}::numeric,
            ${input.cantidadReal}::numeric, ${input.margen}::numeric, ${input.autorizadoPorId}::uuid, ${input.registradoPorId}::uuid)
  `;
}

export async function deleteReservasDePreparacion(tx: Prisma.TransactionClient, tenantId: string, preparacionId: string): Promise<number> {
  const { count } = await tx.reservaStock.deleteMany({ where: { tenantId, preparacionId } });
  return count;
}

/** Non-DROGA lines are excluded from the libro recetario. */
export async function getDrogaTipoControl(
  tx: Prisma.TransactionClient,
  tenantId: string,
  drogaId: string,
): Promise<{ tipoControl: string; clase: string; nombre: string; unidadBaseId: string } | null> {
  const droga = await tx.droga.findUnique({ where: { id: drogaId, tenantId }, select: { tipoControl: true, clase: true, nombre: true, unidadBaseId: true } });
  return droga;
}

export async function getFechaActivacionContralor(tx: Prisma.TransactionClient, tenantId: string): Promise<Date | null> {
  const row = await tx.tenant.findUnique({ where: { id: tenantId }, select: { fechaActivacionContralor: true } });
  return row?.fechaActivacionContralor ?? null;
}

export interface DetalleAsientoInput {
  lineaPesajeId: string;
  descripcion: string;
  cantidad: string;
  unidadTexto: string;
  orden: number;
}

export interface NuevoAsientoRecetarioInput {
  tenantId: string;
  recetaId: string;
  preparaciones: { preparacionId: string; orden: number }[];
  pacienteTexto: string;
  medicoTexto: string;
  formulaTexto: string;
  registradoPorId: string;
  detalles: DetalleAsientoInput[];
}

/** Prescribed ítem plus excipiente and EXCIPIENTE-class adicionales for the libro's fórmula. */
export async function getItemPrescriptoDePreparacion(tx: Prisma.TransactionClient, tenantId: string, preparacionId: string): Promise<ItemPrescripto | null> {
  const prep = await tx.preparacion.findUnique({ where: { id: preparacionId, tenantId }, select: { itemRecetaId: true, excipienteTexto: true } });
  if (!prep) return null;
  const item = await tx.itemReceta.findUnique({
    where: { id: prep.itemRecetaId, tenantId },
    select: {
      formaFarmaceutica: true,
      cantidadUnidades: true,
      fraccionDosisPorUnidad: true,
      cantidadTotal: true,
      unidadTotal: { select: { simbolo: true } },
      componentes: {
        select: {
          cantidad: true,
          modoExpresion: true,
          esPrincipioActivo: true,
          posicion: true,
          droga: { select: { nombre: true } },
          unidadMedida: { select: { simbolo: true } },
          unidadReferencia: { select: { simbolo: true } },
        },
      },
    },
  });
  if (!item) return null;
  // EXCIPIENTE-class adicionales go into the fórmula; MATERIAL never does.
  const adicionales = (await listInsumosDePreparacion(tx, tenantId, preparacionId)).filter((i) => i.tipo === "ADICIONAL" && i.clase === "EXCIPIENTE").map((i) => i.texto);
  return {
    formaFarmaceutica: item.formaFarmaceutica,
    cantidadUnidades: item.cantidadUnidades,
    fraccionDosisPorUnidad: item.fraccionDosisPorUnidad.toString(),
    cantidadTotal: item.cantidadTotal === null ? null : item.cantidadTotal.toString(),
    unidadTotalSimbolo: item.unidadTotal?.simbolo ?? null,
    componentes: item.componentes.map((c) => ({
      drogaNombre: c.droga.nombre,
      cantidad: c.cantidad === null ? null : c.cantidad.toString(),
      unidadSimbolo: simboloParaMostrar(c.modoExpresion, c.unidadMedida.simbolo, c.unidadReferencia?.simbolo ?? null),
      modoExpresion: c.modoExpresion,
      esPrincipioActivo: c.esPrincipioActivo,
      posicion: c.posicion,
    })),
    excipiente: prep.excipienteTexto,
    adicionales,
  };
}

/**
 * Inserts child rows (`asiento_preparacion`, `detalle_asiento`) before `asiento_recetario` using an app-generated UUID:
 * the BEFORE INSERT hash trigger requires them to exist, and both child FKs are DEFERRABLE INITIALLY DEFERRED.
 */
export async function insertAsientoRecetario(tx: Prisma.TransactionClient, input: NuevoAsientoRecetarioInput): Promise<{ id: string; numeroCorrelativo: string }> {
  const asientoId = randomUUID();

  for (const vinculo of input.preparaciones) {
    await tx.asientoPreparacion.create({
      data: { tenantId: input.tenantId, asientoRecetarioId: asientoId, preparacionId: vinculo.preparacionId, orden: vinculo.orden },
    });
  }

  for (const detalle of input.detalles) {
    await tx.detalleAsiento.create({
      data: {
        tenantId: input.tenantId,
        asientoRecetarioId: asientoId,
        lineaPesajeId: detalle.lineaPesajeId,
        descripcion: detalle.descripcion,
        cantidad: detalle.cantidad,
        unidadTexto: detalle.unidadTexto,
        orden: detalle.orden,
      },
    });
  }

  const asiento = await tx.asientoRecetario.create({
    data: {
      id: asientoId,
      tenantId: input.tenantId,
      libroId: PLACEHOLDER_UUID,
      numeroCorrelativo: BigInt(0),
      fechaAsiento: PLACEHOLDER_DATE,
      origen: "SISTEMA",
      recetaId: input.recetaId,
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

export async function getAsientoSistemaDeReceta(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<{ numeroCorrelativo: string } | null> {
  const row = await tx.asientoRecetario.findFirst({ where: { tenantId, recetaId, origen: "SISTEMA" }, select: { numeroCorrelativo: true } });
  return row ? { numeroCorrelativo: row.numeroCorrelativo.toString() } : null;
}

export interface NuevoAsientoContralorInput {
  tenantId: string;
  drogaId: string;
  drogaDescripcion: string;
  cantidad: string;
  unidadMedidaId: string;
  movimientoStockId: string;
  asientoRecetarioId: string;
  registradoPorId: string;
}

/** Trigger-assigned columns use placeholders (overwritten by BEFORE INSERT trigger). */
export async function insertAsientoContralorEgreso(tx: Prisma.TransactionClient, input: NuevoAsientoContralorInput): Promise<{ id: string }> {
  return tx.asientoContralor.create({
    data: {
      tenantId: input.tenantId,
      libroId: PLACEHOLDER_UUID,
      numeroCorrelativo: BigInt(0),
      fechaAsiento: PLACEHOLDER_DATE,
      tipoMovimiento: "EGRESO" as TipoMovimientoContralor,
      drogaId: input.drogaId,
      drogaDescripcion: input.drogaDescripcion,
      cantidad: input.cantidad,
      unidadMedidaId: input.unidadMedidaId,
      saldoAnterior: "0",
      saldoPosterior: "0",
      movimientoStockId: input.movimientoStockId,
      asientoRecetarioId: input.asientoRecetarioId,
      hashIntegridad: "",
      hashAnterior: "",
      registradoPorId: input.registradoPorId,
    },
    select: { id: true },
  });
}

/** Expiry snapshot and tipo must be written in the same UPDATE that confirms (INV-P07). */
export async function updatePreparacionConfirmada(
  tx: Prisma.TransactionClient,
  tenantId: string,
  id: string,
  preparadaPorId: string,
  fechaVencimiento: string,
  tipoVencimiento: TipoVencimientoPreparado,
): Promise<void> {
  await tx.preparacion.update({
    where: { id, tenantId },
    data: {
      estado: "CONFIRMADA",
      confirmadaEn: new Date(),
      preparadaPorId,
      fechaVencimiento: new Date(`${fechaVencimiento}T00:00:00.000Z`), // @db.Date columns are written as UTC midnight.
      tipoVencimiento,
    },
  });
}

/** Reads `meses_vencimiento_preparado` with defensive fallback to 3. */
export async function getMesesVencimientoPreparado(tx: Prisma.TransactionClient, tenantId: string): Promise<number> {
  const row = await tx.parametro.findUnique({
    where: { tenantId_clave: { tenantId, clave: "meses_vencimiento_preparado" } },
    select: { valor: true },
  });
  return parseMesesVencimientoPreparado(row?.valor);
}

export interface PreparacionParaEtiqueta extends DatosEtiqueta {
  id: string;
  confirmadaEn: Date;
  preparadaPorNombre: string;
  preparadaPorApellido: string;
  itemDescripcion: string | null;
  pacienteTexto: string;
  medicoTexto: string;
  formulaTexto: string;
  tenantRazonSocial: string;
  tenantNombreFantasia: string | null;
  tenantMatriculaFarmacia: string | null;
  recetaEstado: EstadoReceta;
  /** True when the preparación's SISTEMA asiento was ANULADO or rectificado. */
  asientoSinEfecto: boolean;
}

/** A preparación's SISTEMA asiento is either its legacy per-ítem one or the por-receta one, never both (INV-P04). */
export function asientoSistemaDe<A>(prep: { asientosRecetario: readonly A[]; asientoPreparacion: { asiento: A } | null }): A | undefined {
  return prep.asientosRecetario[0] ?? prep.asientoPreparacion?.asiento;
}

const SELECT_ASIENTO_ETIQUETA = {
  numeroCorrelativo: true,
  pacienteTexto: true,
  medicoTexto: true,
  formulaTexto: true,
  estado: true,
  _count: { select: { rectificativos: true } },
} satisfies Prisma.AsientoRecetarioSelect;

export async function getPreparacionParaEtiqueta(tx: Prisma.TransactionClient, tenantId: string, preparacionId: string): Promise<PreparacionParaEtiqueta | null> {
  const prep = await tx.preparacion.findUnique({
    where: { id: preparacionId, tenantId },
    select: {
      id: true,
      estado: true,
      confirmadaEn: true,
      fechaVencimiento: true,
      tipoVencimiento: true,
      excipienteTexto: true,
      preparadaPor: { select: { nombre: true, apellido: true } },
      fichaTecnica: {
        select: {
          itemReceta: {
            select: {
              descripcion: true,
              formaFarmaceutica: true,
              cantidadUnidades: true,
              cantidadTotal: true,
              unidadTotal: { select: { simbolo: true } },
              fraccionDosisPorUnidad: true,
              posologia: true,
              componentes: {
                select: {
                  cantidad: true,
                  modoExpresion: true,
                  esPrincipioActivo: true,
                  posicion: true,
                  droga: { select: { nombre: true, tipoControl: true } },
                  drogaAlias: { select: { texto: true } },
                  unidadMedida: { select: { simbolo: true } },
                  unidadReferencia: { select: { simbolo: true } },
                },
              },
              receta: {
                select: {
                  numeroInterno: true,
                  estado: true,
                  medico: { select: { nombre: true, apellido: true, matricula: true, matriculaJurisdiccion: true } },
                },
              },
            },
          },
        },
      },
      asientosRecetario: { where: { origen: "SISTEMA" }, select: SELECT_ASIENTO_ETIQUETA, take: 1 },
      asientoPreparacion: { select: { asiento: { select: SELECT_ASIENTO_ETIQUETA } } },
    },
  });
  if (!prep || prep.estado !== "CONFIRMADA" || !prep.confirmadaEn || !prep.preparadaPor) return null;
  const asiento = asientoSistemaDe(prep);
  if (!asiento) return null; // INV-P04: a CONFIRMADA preparación always has one -- defensive.

  const tenant = await tx.tenant.findUniqueOrThrow({
    where: { id: tenantId },
    select: { razonSocial: true, nombreFantasia: true, matriculaFarmacia: true, domicilio: true, telefonoFijo: true, telefonoCelular: true, zonaHoraria: true },
  });
  const directorTecnico = await getDtTitularParaEtiqueta(tx, tenantId, jornadaDe(prep.confirmadaEn, tenant.zonaHoraria));
  const adicionales = (await listInsumosDePreparacion(tx, tenantId, preparacionId)).filter((i) => i.tipo === "ADICIONAL" && i.clase === "EXCIPIENTE").map((i) => i.texto);

  const item = prep.fichaTecnica.itemReceta;
  const medico = item.receta.medico;
  return {
    id: prep.id,
    confirmadaEn: prep.confirmadaEn,
    preparadaPorNombre: prep.preparadaPor.nombre,
    preparadaPorApellido: prep.preparadaPor.apellido,
    itemDescripcion: item.descripcion,
    formaFarmaceutica: item.formaFarmaceutica,
    cantidadUnidades: item.cantidadUnidades,
    cantidadTotal: item.cantidadTotal === null ? null : item.cantidadTotal.toString(),
    unidadTotalSimbolo: item.unidadTotal?.simbolo ?? null,
    fraccionDosisPorUnidad: item.fraccionDosisPorUnidad.toString(),
    posologia: item.posologia,
    componentes: item.componentes.map((c) => ({
      // Patient label shows the synonym the receta was loaded with (sinonimos-droga R9).
      drogaNombre: c.drogaAlias?.texto ?? c.droga.nombre,
      cantidad: c.cantidad === null ? null : c.cantidad.toString(),
      unidadSimbolo: simboloParaMostrar(c.modoExpresion, c.unidadMedida.simbolo, c.unidadReferencia?.simbolo ?? null),
      modoExpresion: c.modoExpresion,
      esPrincipioActivo: c.esPrincipioActivo,
      esPsicotropico: c.droga.tipoControl === "PSICOTROPICO",
      posicion: c.posicion,
    })),
    recetaNumeroInterno: item.receta.numeroInterno.toString(),
    medicoNombre: medico.nombre,
    medicoApellido: medico.apellido,
    medicoMatricula: medico.matricula,
    medicoJurisdiccion: medico.matriculaJurisdiccion,
    directorTecnico,
    pacienteTexto: asiento.pacienteTexto,
    medicoTexto: asiento.medicoTexto,
    formulaTexto: asiento.formulaTexto,
    asientoNumeroCorrelativo: asiento.numeroCorrelativo.toString(),
    tenantRazonSocial: tenant.razonSocial,
    tenantNombreFantasia: tenant.nombreFantasia,
    tenantMatriculaFarmacia: tenant.matriculaFarmacia,
    tenantDomicilio: tenant.domicilio,
    tenantTelefonoFijo: tenant.telefonoFijo,
    tenantTelefonoCelular: tenant.telefonoCelular,
    fechaVencimiento: prep.fechaVencimiento ? prep.fechaVencimiento.toISOString().slice(0, 10) : null, // @db.Date comes back as UTC midnight.
    tipoVencimiento: prep.tipoVencimiento,
    excipientes: [...(prep.excipienteTexto ? [prep.excipienteTexto] : []), ...adicionales],
    recetaEstado: item.receta.estado,
    asientoSinEfecto: asiento.estado === "ANULADO" || asiento._count.rectificativos > 0,
  };
}

/** Tenant default for "Incluir excipientes en la etiqueta" (off if no row). */
export async function getIncluirExcipientesEnEtiqueta(tx: Prisma.TransactionClient, tenantId: string): Promise<boolean> {
  const row = await tx.etiquetaHoja.findFirst({ where: { tenantId }, select: { incluirExcipientes: true } });
  return row?.incluirExcipientes ?? false;
}

/** Always uses the DT TITULAR (never SUPLENTE, openspec/specs/etiqueta-preparado/spec.md R8) vigente on `jornada`, or current titular. */
export async function getDtTitularParaEtiqueta(
  tx: Prisma.TransactionClient,
  tenantId: string,
  jornada: string,
): Promise<{ nombre: string; apellido: string; matricula: string } | null> {
  const fecha = new Date(`${jornada}T00:00:00.000Z`); // @db.Date columns compare as UTC midnight.
  const select = { matricula: true, usuario: { select: { nombre: true, apellido: true } } } satisfies Prisma.DesignacionDirectorTecnicoSelect;
  const dt =
    (await tx.designacionDirectorTecnico.findFirst({
      where: { tenantId, caracter: "TITULAR", vigenteDesde: { lte: fecha }, OR: [{ vigenteHasta: null }, { vigenteHasta: { gte: fecha } }] },
      orderBy: [{ vigenteDesde: "desc" }],
      select,
    })) ??
    (await tx.designacionDirectorTecnico.findFirst({
      where: { tenantId, caracter: "TITULAR", vigenteHasta: null },
      orderBy: [{ vigenteDesde: "desc" }],
      select,
    }));
  return dt ? { nombre: dt.usuario.nombre, apellido: dt.usuario.apellido, matricula: dt.matricula } : null;
}

export async function getEtiquetaExistente(tx: Prisma.TransactionClient, tenantId: string, preparacionId: string): Promise<{ id: string } | null> {
  return tx.etiqueta.findUnique({ where: { tenantId_preparacionId: { tenantId, preparacionId } }, select: { id: true } });
}

export async function insertEtiqueta(tx: Prisma.TransactionClient, tenantId: string, preparacionId: string, contenido: string): Promise<{ id: string }> {
  return tx.etiqueta.create({ data: { tenantId, preparacionId, contenido }, select: { id: true } });
}

export interface EtiquetaParaImprimir {
  id: string;
  preparacionId: string;
  contenido: string;
  generadaEn: Date;
  impresa: boolean;
}

export async function getEtiquetaParaImprimir(tx: Prisma.TransactionClient, tenantId: string, preparacionId: string): Promise<EtiquetaParaImprimir | null> {
  return tx.etiqueta.findUnique({
    where: { tenantId_preparacionId: { tenantId, preparacionId } },
    select: { id: true, preparacionId: true, contenido: true, generadaEn: true, impresa: true },
  });
}

export async function marcarEtiquetaImpresa(tx: Prisma.TransactionClient, tenantId: string, id: string, impresaPorId: string): Promise<void> {
  await tx.etiqueta.updateMany({ where: { id, tenantId, impresa: false }, data: { impresa: true, impresaEn: new Date(), impresaPorId } });
}

/** Defined here (infra) so `etiqueta-pdf.ts` can import it without reaching into `application/`. */
export interface EtiquetaParaImprimirDatos extends PreparacionParaEtiqueta {
  etiquetaId: string;
  generadaEn: Date;
  contenido: string;
}

export interface PreparacionListItem {
  id: string;
  estado: EstadoPreparacion;
  fichaTecnicaId: string;
  iniciadaEn: Date;
  confirmadaEn: Date | null;
  itemDescripcion: string | null;
  formaFarmaceutica: string;
  recetaId: string;
  recetaNumeroInterno: string;
  pacienteNombre: string;
  pacienteApellido: string;
  etiqueta: { impresa: boolean } | null;
}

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

async function resolverPersonas(tx: Prisma.TransactionClient, tenantId: string, filter: FiltroRecetaPreparaciones): Promise<PersonasDelFiltro> {
  const paciente = filter.paciente?.trim();
  const medico = filter.medico?.trim();
  return {
    pacienteIds: paciente ? await buscarPersonasPorNombre(tx, "paciente", tenantId, paciente) : [],
    medicoIds: medico ? await buscarPersonasPorNombre(tx, "medico", tenantId, medico) : [],
  };
}

function condicionesRecetaSql(filter: FiltroRecetaPreparaciones & PersonasDelFiltro): Prisma.Sql {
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

function whereReceta(filter: FiltroRecetaPreparaciones & PersonasDelFiltro & { numeroInterno?: string }, zonaHoraria: string): Prisma.RecetaWhereInput | null {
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

export interface ListPreparacionesFilter extends FiltroRecetaPreparaciones {
  tenantId: string;
  estado?: EstadoPreparacion;
  numeroInterno?: string;
  desde?: string;
  hasta?: string;
  sinEtiquetaImpresa?: boolean;
  page: number;
  pageSize: number;
}

export type FiltroComunPreparaciones = Omit<ListPreparacionesFilter, "estado" | "sinEtiquetaImpresa" | "page" | "pageSize"> & PersonasDelFiltro;

async function zonaHorariaTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { zonaHoraria: true } });
  return tenant.zonaHoraria;
}

function whereComun(filter: FiltroComunPreparaciones, zonaHoraria: string): Prisma.PreparacionWhereInput {
  const where: Prisma.PreparacionWhereInput = { tenantId: filter.tenantId };
  const receta = whereReceta(filter, zonaHoraria);
  if (receta) where.fichaTecnica = { itemReceta: { receta } };
  if (filter.desde || filter.hasta) {
    const { desde, hastaExclusivo } = rangoDeJornadas(filter.desde, filter.hasta, zonaHoraria);
    where.iniciadaEn = { ...(desde ? { gte: desde } : {}), ...(hastaExclusivo ? { lt: hastaExclusivo } : {}) };
  }
  return where;
}

const SIN_ETIQUETA_IMPRESA: Prisma.PreparacionWhereInput = { OR: [{ etiqueta: { is: null } }, { etiqueta: { is: { impresa: false } } }] };

/** Confirmadas also includes INICIADA preparaciones holding a stock reserva (openspec/specs/reserva-stock-preparacion/spec.md R26). */
async function wherePestana(
  tx: Prisma.TransactionClient,
  tenantId: string,
  comun: Prisma.PreparacionWhereInput,
  estado: EstadoPreparacion,
  sinEtiquetaImpresa: boolean,
): Promise<Prisma.PreparacionWhereInput> {
  if (estado !== "CONFIRMADA") return { AND: [comun, { estado }] };
  const reservadas = await tx.reservaStock.findMany({ where: { tenantId }, distinct: ["preparacionId"], select: { preparacionId: true } });
  const estadoWhere: Prisma.PreparacionWhereInput = { OR: [{ estado }, { estado: "INICIADA", id: { in: reservadas.map((r) => r.preparacionId) } }] };
  return sinEtiquetaImpresa ? { AND: [comun, estadoWhere, SIN_ETIQUETA_IMPRESA] } : { AND: [comun, estadoWhere] };
}

export async function listPreparaciones(
  tx: Prisma.TransactionClient,
  filter: ListPreparacionesFilter,
): Promise<{ items: PreparacionListItem[]; total: number; zonaHoraria: string }> {
  const zonaHoraria = await zonaHorariaTenant(tx, filter.tenantId);
  const comun = whereComun({ ...filter, ...(await resolverPersonas(tx, filter.tenantId, filter)) }, zonaHoraria);
  const where = filter.estado ? await wherePestana(tx, filter.tenantId, comun, filter.estado, filter.sinEtiquetaImpresa ?? false) : comun;
  const skip = (filter.page - 1) * filter.pageSize;

  const total = await tx.preparacion.count({ where });
  const rows = await tx.preparacion.findMany({
    where,
    orderBy: [{ iniciadaEn: "desc" }],
    skip,
    take: filter.pageSize,
    select: {
      id: true,
      estado: true,
      fichaTecnicaId: true,
      iniciadaEn: true,
      confirmadaEn: true,
      etiqueta: { select: { impresa: true } },
      fichaTecnica: {
        select: {
          itemReceta: {
            select: {
              descripcion: true,
              formaFarmaceutica: true,
              receta: { select: { id: true, numeroInterno: true, paciente: { select: { nombre: true, apellido: true } } } },
            },
          },
        },
      },
    },
  });

  return {
    total,
    zonaHoraria,
    items: rows.map((r) => ({
      id: r.id,
      estado: r.estado,
      fichaTecnicaId: r.fichaTecnicaId,
      iniciadaEn: r.iniciadaEn,
      confirmadaEn: r.confirmadaEn,
      itemDescripcion: r.fichaTecnica.itemReceta.descripcion,
      formaFarmaceutica: r.fichaTecnica.itemReceta.formaFarmaceutica,
      recetaId: r.fichaTecnica.itemReceta.receta.id,
      recetaNumeroInterno: r.fichaTecnica.itemReceta.receta.numeroInterno.toString(),
      pacienteNombre: r.fichaTecnica.itemReceta.receta.paciente.nombre,
      pacienteApellido: r.fichaTecnica.itemReceta.receta.paciente.apellido,
      etiqueta: r.etiqueta ? { impresa: r.etiqueta.impresa } : null,
    })),
  };
}

/** An ítem still needs a preparación when no version has an INICIADA or CONFIRMADA preparación (`item_receta_id` is trigger-copied). */
const ITEM_SIN_PREPARACION_ACTIVA = Prisma.sql`
  NOT EXISTS (
    SELECT 1
    FROM fsj.preparacion p
    WHERE p.tenant_id = ir.tenant_id AND p.item_receta_id = ir.id AND p.estado IN ('INICIADA', 'CONFIRMADA')
  )
`;

export interface RecetaPendienteFila {
  recetaId: string;
  recetaNumeroInterno: string;
  recetaFechaIngreso: Date;
  pacienteNombre: string;
  pacienteApellido: string;
}

export interface ListRecetasPendientesFilter extends FiltroRecetaPreparaciones, PersonasDelFiltro {
  tenantId: string;
  numeroInterno?: string;
  desde?: string;
  hasta?: string;
  page: number;
  pageSize: number;
}

export interface ListRecetasPendientesRow {
  total: number;
  zona_horaria: string;
  receta_id: string | null;
  receta_numero_interno: string | null;
  receta_fecha_ingreso: Date | null;
  paciente_nombre: string | null;
  paciente_apellido: string | null;
}

/** Pendientes tab SQL: untaken recetas with at least one pending ítem, oldest first (`fecha_ingreso`, `numero_interno`). */
export function listRecetasPendientesSql(filter: ListRecetasPendientesFilter): Prisma.Sql {
  const numero = filter.numeroInterno?.replace(/\D/g, "") || null;
  const desde = filter.desde ?? null;
  const hasta = filter.hasta ?? null;
  const skip = (filter.page - 1) * filter.pageSize;

  return Prisma.sql`
    WITH filtradas AS (
      SELECT
        r.id AS receta_id,
        r.numero_interno,
        r.fecha_ingreso,
        pa.nombre AS paciente_nombre,
        pa.apellido AS paciente_apellido
      FROM fsj.receta r
      JOIN fsj.tenant tn ON tn.id = r.tenant_id
      JOIN fsj.paciente pa ON pa.tenant_id = r.tenant_id AND pa.id = r.paciente_id
      WHERE r.tenant_id = ${filter.tenantId}::uuid
        AND r.estado IN ('PENDIENTE_PREPARACION', 'EN_PREPARACION')
        AND r.tomada_por_id IS NULL
        AND (${numero}::bigint IS NULL OR r.numero_interno = ${numero}::bigint)
        AND (${desde}::date IS NULL OR fsj.jornada_de(r.fecha_ingreso, tn.zona_horaria) >= ${desde}::date)
        AND (${hasta}::date IS NULL OR fsj.jornada_de(r.fecha_ingreso, tn.zona_horaria) <= ${hasta}::date)
        ${condicionesRecetaSql(filter)}
        AND EXISTS (
          SELECT 1
          FROM fsj.item_receta ir
          WHERE ir.tenant_id = r.tenant_id AND ir.receta_id = r.id AND ${ITEM_SIN_PREPARACION_ACTIVA}
        )
    )
    SELECT
      t.total,
      t.zona_horaria,
      f.receta_id,
      f.numero_interno::text AS receta_numero_interno,
      f.fecha_ingreso AS receta_fecha_ingreso,
      f.paciente_nombre,
      f.paciente_apellido
    FROM (
      SELECT
        (SELECT count(*)::int FROM filtradas) AS total,
        (SELECT zona_horaria FROM fsj.tenant WHERE id = ${filter.tenantId}::uuid) AS zona_horaria
    ) t
    LEFT JOIN LATERAL (
      SELECT *
      FROM filtradas
      ORDER BY fecha_ingreso ASC, numero_interno ASC
      LIMIT ${filter.pageSize}::int OFFSET ${skip}::int
    ) f ON true
  `;
}

export async function listRecetasPendientes(
  tx: Prisma.TransactionClient,
  filter: ListRecetasPendientesFilter,
): Promise<{ items: RecetaPendienteFila[]; total: number; zonaHoraria: string }> {
  const rows = await tx.$queryRaw<ListRecetasPendientesRow[]>(listRecetasPendientesSql({ ...filter, ...(await resolverPersonas(tx, filter.tenantId, filter)) }));
  if (!rows[0]) throw new Error(`listRecetasPendientes: no row for tenant ${filter.tenantId}`);

  return {
    total: rows[0].total,
    zonaHoraria: rows[0].zona_horaria,
    items: rows
      .filter((row) => row.receta_id !== null)
      .map((row) => ({
        recetaId: row.receta_id!,
        recetaNumeroInterno: row.receta_numero_interno!,
        recetaFechaIngreso: row.receta_fecha_ingreso!,
        pacienteNombre: row.paciente_nombre!,
        pacienteApellido: row.paciente_apellido!,
      })),
  };
}

export interface ItemPendienteFila {
  recetaId: string;
  itemRecetaId: string;
  itemDescripcion: string | null;
  formaFarmaceutica: string;
  cantidadUnidades: number;
  cantidadTotal: string | null;
  unidadTotalSimbolo: string | null;
  posologia: string | null;
  duracionTratamientoDias: number | null;
  posicion: number;
  totalItems: number;
}

export interface ListItemsPendientesRow {
  receta_id: string;
  item_receta_id: string;
  item_descripcion: string | null;
  forma_farmaceutica: string;
  cantidad_unidades: number;
  cantidad_total: string | null;
  unidad_total_simbolo: string | null;
  posologia: string | null;
  duracion_tratamiento_dias: number | null;
  posicion: number;
  total_items: number;
}

/**
 * Orders by `ctid` to deterministically match the receta detail page's heap scan order (`item_receta` has no order column);
 * position is computed over all ítems of the receta.
 */
export function listItemsPendientesDeRecetasSql(tenantId: string, recetaIds: string[]): Prisma.Sql {
  return Prisma.sql`
    WITH items AS (
      SELECT
        ir.id,
        ir.tenant_id,
        ir.receta_id,
        ir.descripcion,
        ir.forma_farmaceutica,
        ir.cantidad_unidades,
        ir.cantidad_total,
        ir.unidad_total_id,
        ir.posologia,
        ir.duracion_tratamiento_dias,
        row_number() OVER (PARTITION BY ir.receta_id ORDER BY ir.ctid)::int AS posicion,
        count(*) OVER (PARTITION BY ir.receta_id)::int AS total_items
      FROM fsj.item_receta ir
      WHERE ir.tenant_id = ${tenantId}::uuid AND ir.receta_id = ANY(${recetaIds}::uuid[])
    )
    SELECT
      ir.receta_id,
      ir.id AS item_receta_id,
      ir.descripcion AS item_descripcion,
      ir.forma_farmaceutica::text AS forma_farmaceutica,
      ir.cantidad_unidades,
      ir.cantidad_total::text AS cantidad_total,
      ut.simbolo AS unidad_total_simbolo,
      ir.posologia,
      ir.duracion_tratamiento_dias,
      ir.posicion,
      ir.total_items
    FROM items ir
    LEFT JOIN fsj.unidad_medida ut ON ut.id = ir.unidad_total_id
    WHERE ${ITEM_SIN_PREPARACION_ACTIVA}
    ORDER BY ir.receta_id, ir.posicion ASC
  `;
}

export async function listItemsPendientesDeRecetas(
  tx: Prisma.TransactionClient,
  tenantId: string,
  recetaIds: string[],
): Promise<Map<string, ItemPendienteFila[]>> {
  const porReceta = new Map<string, ItemPendienteFila[]>();
  if (recetaIds.length === 0) return porReceta;
  const rows = await tx.$queryRaw<ListItemsPendientesRow[]>(listItemsPendientesDeRecetasSql(tenantId, recetaIds));
  for (const row of rows) {
    const items = porReceta.get(row.receta_id) ?? [];
    items.push({
      recetaId: row.receta_id,
      itemRecetaId: row.item_receta_id,
      itemDescripcion: row.item_descripcion,
      formaFarmaceutica: row.forma_farmaceutica,
      cantidadUnidades: row.cantidad_unidades,
      cantidadTotal: row.cantidad_total,
      unidadTotalSimbolo: row.unidad_total_simbolo,
      posologia: row.posologia,
      duracionTratamientoDias: row.duracion_tratamiento_dias,
      posicion: row.posicion,
      totalItems: row.total_items,
    });
    porReceta.set(row.receta_id, items);
  }
  return porReceta;
}

export interface ComponenteDePendiente {
  id: string;
  drogaNombre: string;
  sinonimo: string | null;
  cantidad: string | null;
  unidadMedidaSimbolo: string;
  modoExpresion: ModoExpresion;
  esPrincipioActivo: boolean;
  posicion: number | null;
}

export interface ListComponentesDePendientesRow {
  item_receta_id: string;
  id: string;
  droga_nombre: string;
  sinonimo: string | null;
  cantidad: string | null;
  unidad_medida_simbolo: string;
  unidad_referencia_simbolo: string | null;
  modo_expresion: ModoExpresion;
  es_principio_activo: boolean;
  posicion: number | null;
}

export function listComponentesDePendientesSql(tenantId: string, itemIds: string[]): Prisma.Sql {
  return Prisma.sql`
    SELECT
      c.item_receta_id,
      c.id,
      d.nombre AS droga_nombre,
      da.texto AS sinonimo,
      c.cantidad::text AS cantidad,
      um.simbolo AS unidad_medida_simbolo,
      ur.simbolo AS unidad_referencia_simbolo,
      c.modo_expresion::text AS modo_expresion,
      c.es_principio_activo,
      c.posicion
    FROM fsj.componente_item_receta c
    JOIN fsj.droga d ON d.tenant_id = c.tenant_id AND d.id = c.droga_id
    LEFT JOIN fsj.droga_alias da ON da.tenant_id = c.tenant_id AND da.id = c.droga_alias_id
    JOIN fsj.unidad_medida um ON um.id = c.unidad_medida_id
    LEFT JOIN fsj.unidad_medida ur ON ur.id = c.unidad_referencia_id
    WHERE c.tenant_id = ${tenantId}::uuid AND c.item_receta_id = ANY(${itemIds}::uuid[])
  `;
}

/** Componentes by ítem id, each ítem's in `ordenarComponentes` order; an ítem without componentes is absent from the map. No query for an empty page. */
export async function listComponentesDePendientes(
  tx: Prisma.TransactionClient,
  tenantId: string,
  itemIds: string[],
): Promise<Map<string, ComponenteDePendiente[]>> {
  const porItem = new Map<string, ComponenteDePendiente[]>();
  if (itemIds.length === 0) return porItem;
  const rows = await tx.$queryRaw<ListComponentesDePendientesRow[]>(listComponentesDePendientesSql(tenantId, itemIds));
  for (const row of rows) {
    const componentes = porItem.get(row.item_receta_id) ?? [];
    componentes.push({
      id: row.id,
      drogaNombre: row.droga_nombre,
      sinonimo: row.sinonimo,
      cantidad: row.cantidad,
      unidadMedidaSimbolo: simboloParaMostrar(row.modo_expresion, row.unidad_medida_simbolo, row.unidad_referencia_simbolo),
      modoExpresion: row.modo_expresion,
      esPrincipioActivo: row.es_principio_activo,
      posicion: row.posicion,
    });
    porItem.set(row.item_receta_id, componentes);
  }
  for (const [itemId, componentes] of porItem) porItem.set(itemId, ordenarComponentes(componentes));
  return porItem;
}

// ============================================================================
// En curso: recetas taken by the lab that still have ítems to confirm
// ============================================================================

export interface RecetaEnCursoFila {
  recetaId: string;
  recetaNumeroInterno: string;
  pacienteNombre: string;
  pacienteApellido: string;
  /** "Apellido, Nombre". */
  tomadaPorNombre: string;
  tomadaEn: Date;
  totalItems: number;
  itemsConfirmados: number;
  /** Every ítem of the receta, in load order (same order as the Pendientes list). */
  items: ItemEnCurso[];
}

export interface ItemEnCurso {
  itemDescripcion: string | null;
  formaFarmaceutica: string;
}

export interface ListRecetasEnCursoFilter extends FiltroRecetaPreparaciones, PersonasDelFiltro {
  tenantId: string;
  /** Nº interno de la receta (digits). */
  numeroInterno?: string;
  /** `YYYY-MM-DD` on `tomada_en`, as the tenant's calendar day (inclusive). */
  desde?: string;
  hasta?: string;
  page: number;
  pageSize: number;
}

/** One row of `listRecetasEnCursoSql`: every page column is NULL on the single row of an empty page. */
export interface ListRecetasEnCursoRow {
  total: number;
  zona_horaria: string;
  receta_id: string | null;
  receta_numero_interno: string | null;
  paciente_nombre: string | null;
  paciente_apellido: string | null;
  tomada_por_nombre: string | null;
  tomada_por_apellido: string | null;
  tomada_en: Date | null;
  total_items: number | null;
  items_confirmados: number | null;
  items: ItemEnCurso[] | null;
}

/** En curso tab SQL: taken recetas with at least one item neither CONFIRMADA nor reserved (matches `idx_receta_tenant_tomada_en_curso`), oldest toma first. */
export function listRecetasEnCursoSql(filter: ListRecetasEnCursoFilter): Prisma.Sql {
  const numero = filter.numeroInterno?.replace(/\D/g, "") || null;
  const desde = filter.desde ?? null;
  const hasta = filter.hasta ?? null;
  const skip = (filter.page - 1) * filter.pageSize;

  return Prisma.sql`
    WITH filtradas AS (
      SELECT
        r.id AS receta_id,
        r.numero_interno,
        r.tomada_en,
        pa.nombre AS paciente_nombre,
        pa.apellido AS paciente_apellido,
        u.nombre AS tomada_por_nombre,
        u.apellido AS tomada_por_apellido,
        avance.total_items,
        avance.items_confirmados,
        avance.items
      FROM fsj.receta r
      JOIN fsj.tenant tn ON tn.id = r.tenant_id
      JOIN fsj.paciente pa ON pa.tenant_id = r.tenant_id AND pa.id = r.paciente_id
      JOIN fsj.usuario u ON u.tenant_id = r.tenant_id AND u.id = r.tomada_por_id
      CROSS JOIN LATERAL (
        SELECT
          count(*)::int AS total_items,
          (count(*) FILTER (
            WHERE EXISTS (
              SELECT 1 FROM fsj.preparacion p
              WHERE p.tenant_id = ir.tenant_id AND p.item_receta_id = ir.id AND p.estado = 'CONFIRMADA'
            )
          ))::int AS items_confirmados,
          (count(*) FILTER (
            WHERE EXISTS (
              SELECT 1 FROM fsj.preparacion p
              WHERE p.tenant_id = ir.tenant_id AND p.item_receta_id = ir.id
                AND (
                  p.estado = 'CONFIRMADA'
                  OR (p.estado = 'INICIADA' AND EXISTS (SELECT 1 FROM fsj.reserva_stock rs WHERE rs.tenant_id = p.tenant_id AND rs.preparacion_id = p.id))
                )
            )
          ))::int AS items_preparados,
          json_agg(
            json_build_object('itemDescripcion', ir.descripcion, 'formaFarmaceutica', ir.forma_farmaceutica::text)
            ORDER BY ir.ctid
          ) AS items
        FROM fsj.item_receta ir
        WHERE ir.tenant_id = r.tenant_id AND ir.receta_id = r.id
      ) avance
      WHERE r.tenant_id = ${filter.tenantId}::uuid
        AND r.tomada_por_id IS NOT NULL
        AND r.estado IN ('PENDIENTE_PREPARACION', 'EN_PREPARACION')
        AND avance.items_preparados < avance.total_items
        AND (${numero}::bigint IS NULL OR r.numero_interno = ${numero}::bigint)
        AND (${desde}::date IS NULL OR fsj.jornada_de(r.tomada_en, tn.zona_horaria) >= ${desde}::date)
        AND (${hasta}::date IS NULL OR fsj.jornada_de(r.tomada_en, tn.zona_horaria) <= ${hasta}::date)
        ${condicionesRecetaSql(filter)}
    )
    SELECT
      t.total,
      t.zona_horaria,
      f.receta_id,
      f.numero_interno::text AS receta_numero_interno,
      f.paciente_nombre,
      f.paciente_apellido,
      f.tomada_por_nombre,
      f.tomada_por_apellido,
      f.tomada_en,
      f.total_items,
      f.items_confirmados,
      f.items
    FROM (
      SELECT
        (SELECT count(*)::int FROM filtradas) AS total,
        (SELECT zona_horaria FROM fsj.tenant WHERE id = ${filter.tenantId}::uuid) AS zona_horaria
    ) t
    LEFT JOIN LATERAL (
      SELECT *
      FROM filtradas
      ORDER BY tomada_en ASC, numero_interno ASC
      LIMIT ${filter.pageSize}::int OFFSET ${skip}::int
    ) f ON true
  `;
}

export async function listRecetasEnCurso(
  tx: Prisma.TransactionClient,
  filter: ListRecetasEnCursoFilter,
): Promise<{ items: RecetaEnCursoFila[]; total: number; zonaHoraria: string }> {
  const rows = await tx.$queryRaw<ListRecetasEnCursoRow[]>(listRecetasEnCursoSql({ ...filter, ...(await resolverPersonas(tx, filter.tenantId, filter)) }));
  if (!rows[0]) throw new Error(`listRecetasEnCurso: no row for tenant ${filter.tenantId}`);

  return {
    total: rows[0].total,
    zonaHoraria: rows[0].zona_horaria,
    items: rows
      .filter((row) => row.receta_id !== null)
      .map((row) => ({
        recetaId: row.receta_id!,
        recetaNumeroInterno: row.receta_numero_interno!,
        pacienteNombre: row.paciente_nombre!,
        pacienteApellido: row.paciente_apellido!,
        tomadaPorNombre: `${row.tomada_por_apellido!}, ${row.tomada_por_nombre!}`,
        tomadaEn: row.tomada_en!,
        totalItems: row.total_items!,
        itemsConfirmados: row.items_confirmados!,
        items: row.items!,
      })),
  };
}

export interface TomaDeReceta {
  id: string;
  numeroInterno: string;
  estado: EstadoReceta;
  tomadaPorId: string | null;
  tomadaPorNombre: string | null;
  tomadaEn: Date | null;
  zonaHoraria: string;
}

export async function getTomaDeReceta(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<TomaDeReceta | null> {
  const receta = await tx.receta.findUnique({
    where: { id: recetaId, tenantId },
    select: { id: true, numeroInterno: true, estado: true, tomadaPorId: true, tomadaEn: true, tomadaPor: { select: { nombre: true, apellido: true } } },
  });
  if (!receta) return null;
  return {
    id: receta.id,
    numeroInterno: receta.numeroInterno.toString(),
    estado: receta.estado,
    tomadaPorId: receta.tomadaPorId,
    tomadaPorNombre: receta.tomadaPor ? `${receta.tomadaPor.apellido}, ${receta.tomadaPor.nombre}` : null,
    tomadaEn: receta.tomadaEn,
    zonaHoraria: await zonaHorariaTenant(tx, tenantId),
  };
}

export interface AvanceDeItem {
  itemRecetaId: string;
  posicion: number;
  iniciada: boolean;
  confirmada: boolean;
}

export async function getAvanceItemsDeReceta(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<AvanceDeItem[]> {
  const rows = await tx.$queryRaw<{ item_receta_id: string; posicion: number; iniciada: boolean; confirmada: boolean }[]>`
    SELECT
      ir.id AS item_receta_id,
      row_number() OVER (ORDER BY ir.ctid)::int AS posicion,
      EXISTS (SELECT 1 FROM fsj.preparacion p WHERE p.tenant_id = ir.tenant_id AND p.item_receta_id = ir.id AND p.estado = 'INICIADA') AS iniciada,
      EXISTS (SELECT 1 FROM fsj.preparacion p WHERE p.tenant_id = ir.tenant_id AND p.item_receta_id = ir.id AND p.estado = 'CONFIRMADA') AS confirmada
    FROM fsj.item_receta ir
    WHERE ir.tenant_id = ${tenantId}::uuid AND ir.receta_id = ${recetaId}::uuid
    ORDER BY posicion
  `;
  return rows.map((r) => ({ itemRecetaId: r.item_receta_id, posicion: r.posicion, iniciada: r.iniciada, confirmada: r.confirmada }));
}

export async function setTomaDeReceta(tx: Prisma.TransactionClient, tenantId: string, recetaId: string, usuarioId: string): Promise<Date> {
  const rows = await tx.$queryRaw<{ tomada_en: Date }[]>`
    UPDATE fsj.receta
    SET tomada_por_id = ${usuarioId}::uuid, tomada_en = now()
    WHERE id = ${recetaId}::uuid AND tenant_id = ${tenantId}::uuid
    RETURNING tomada_en
  `;
  if (!rows[0]) throw new Error(`setTomaDeReceta: no receta ${recetaId}`);
  return rows[0].tomada_en;
}

export async function clearTomaDeReceta(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<void> {
  await tx.$executeRaw`
    UPDATE fsj.receta
    SET tomada_por_id = NULL, tomada_en = NULL
    WHERE id = ${recetaId}::uuid AND tenant_id = ${tenantId}::uuid
  `;
}

export interface RecetaDePreparacion {
  recetaId: string;
  estado: EstadoReceta;
  tomada: boolean;
  itemsSinConfirmar: number;
}

export async function getRecetaDePreparacion(tx: Prisma.TransactionClient, tenantId: string, itemRecetaId: string): Promise<RecetaDePreparacion | null> {
  const rows = await tx.$queryRaw<{ receta_id: string; estado: EstadoReceta; tomada: boolean; items_sin_confirmar: number }[]>`
    SELECT
      r.id AS receta_id,
      r.estado::text AS estado,
      (r.tomada_por_id IS NOT NULL) AS tomada,
      (
        SELECT count(*)::int
        FROM fsj.item_receta ir
        WHERE ir.tenant_id = r.tenant_id AND ir.receta_id = r.id
          AND NOT EXISTS (
            SELECT 1 FROM fsj.preparacion p
            WHERE p.tenant_id = ir.tenant_id AND p.item_receta_id = ir.id AND p.estado = 'CONFIRMADA'
          )
      ) AS items_sin_confirmar
    FROM fsj.item_receta i
    JOIN fsj.receta r ON r.tenant_id = i.tenant_id AND r.id = i.receta_id
    WHERE i.tenant_id = ${tenantId}::uuid AND i.id = ${itemRecetaId}::uuid
  `;
  const row = rows[0];
  return row ? { recetaId: row.receta_id, estado: row.estado, tomada: row.tomada, itemsSinConfirmar: row.items_sin_confirmar } : null;
}

export interface LineaDeFichaToma {
  drogaId: string;
  drogaNombre: string;
  cantidadTeorica: string | null;
  excesoAplicado: string;
  cantidadAPesar: string | null;
  unidadSimbolo: string;
  esEnraseManual: boolean;
  orden: number;
  prescripcion: string | null;
}

export interface LineaDeFichaTomaConUnidades extends LineaDeFichaToma {
  unidad: UnidadDeConversion;
  unidadStock: UnidadDeConversion & { simbolo: string };
}

export interface FichaDeItemToma {
  id: string;
  version: number;
  generadaEn: Date;
  generadaPorNombre: string;
  lineas: LineaDeFichaTomaConUnidades[];
}

export interface ItemDeToma {
  id: string;
  descripcion: string | null;
  formaFarmaceutica: string;
  cantidadUnidades: number;
  cantidadTotal: string | null;
  unidadTotalSimbolo: string | null;
  posologia: string | null;
  duracionTratamientoDias: number | null;
  componentes: ComponenteDePendiente[];
  /** Live preparación's ficha (R20), else the latest version; `null` when none. */
  ficha: FichaDeItemToma | null;
  preparacion: PreparacionDeItemToma | null;
}

export interface ReservaDeItemToma {
  partidaId: string;
  drogaNombre: string;
  lote: string;
  cantidad: string;
  unidadSimbolo: string;
  fechaVencimiento: string | null;
  equivalenciaManual?: boolean;
}

export interface PreparacionDeItemToma {
  id: string;
  estado: "INICIADA" | "CONFIRMADA";
  fichaTecnicaId: string;
  reservas: ReservaDeItemToma[];
  /** True when all reserved quantities still fit their partidas and none expired; `false` prompts "Modificar reserva". */
  reservaAlcanza: boolean;
  etiquetaGenerada: boolean;
  asientoSinEfecto: boolean;
  excipiente: string | null;
  insumos: { tipo: TipoInsumo; texto: string }[];
}

export interface RecetaDeToma {
  id: string;
  numeroInterno: string;
  estado: EstadoReceta;
  origen: string;
  fechaPrescripcion: Date;
  fechaIngreso: Date;
  diagnosticoCodigo: string | null;
  diagnosticoDescripcion: string | null;
  domicilioPaciente: string | null;
  pacienteNombre: string;
  pacienteApellido: string;
  medicoNombre: string;
  medicoApellido: string;
  medicoMatricula: string;
  tomadaPorId: string | null;
  tomadaPorNombre: string | null;
  tomadaEn: Date | null;
  zonaHoraria: string;
  /** Same unordered read as receta detail page so "Ítem N" matches. */
  items: ItemDeToma[];
}

const SELECT_ASIENTO_SIN_EFECTO = { estado: true, _count: { select: { rectificativos: true } } } satisfies Prisma.AsientoRecetarioSelect;

export async function getRecetaDeToma(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<RecetaDeToma | null> {
  const receta = await tx.receta.findUnique({
    where: { id: recetaId, tenantId },
    select: {
      id: true,
      numeroInterno: true,
      estado: true,
      origen: true,
      fechaPrescripcion: true,
      fechaIngreso: true,
      diagnosticoCodigo: true,
      diagnosticoDescripcion: true,
      domicilioPaciente: true,
      tomadaPorId: true,
      tomadaEn: true,
      tomadaPor: { select: { nombre: true, apellido: true } },
      paciente: { select: { nombre: true, apellido: true } },
      medico: { select: { nombre: true, apellido: true, matricula: true } },
      items: {
        select: {
          id: true,
          descripcion: true,
          formaFarmaceutica: true,
          cantidadUnidades: true,
          fraccionDosisPorUnidad: true,
          cantidadTotal: true,
          unidadTotal: { select: { simbolo: true } },
          posologia: true,
          duracionTratamientoDias: true,
          componentes: {
            select: {
              id: true,
              cantidad: true,
              modoExpresion: true,
              esPrincipioActivo: true,
              posicion: true,
              droga: { select: { nombre: true } },
              drogaAlias: { select: { texto: true } },
              unidadMedida: { select: { simbolo: true } },
              unidadReferencia: { select: { simbolo: true } },
            },
          },
          fichas: { orderBy: { version: "desc" }, take: 1, select: SELECT_FICHA_TOMA },
        },
      },
    },
  });
  if (!receta) return null;

  const preparaciones = await tx.preparacion.findMany({
    where: { tenantId, itemRecetaId: { in: receta.items.map((i) => i.id) }, estado: { in: ["INICIADA", "CONFIRMADA"] } },
    select: {
      id: true,
      estado: true,
      itemRecetaId: true,
      fichaTecnicaId: true,
      excipienteTexto: true,
      excipienteDrogaId: true,
      excipienteCantidad: true,
      excipienteCantidadPorUnidad: true,
      etiqueta: { select: { id: true } },
      asientosRecetario: { where: { origen: "SISTEMA" }, take: 1, select: SELECT_ASIENTO_SIN_EFECTO },
      asientoPreparacion: { select: { asiento: { select: SELECT_ASIENTO_SIN_EFECTO } } },
    },
  });
  const excipienteIds = [...new Set(preparaciones.flatMap((p) => (p.excipienteDrogaId ? [p.excipienteDrogaId] : [])))];
  const drogasExcipiente = new Map(
    (excipienteIds.length === 0
      ? []
      : await tx.droga.findMany({ where: { tenantId, id: { in: excipienteIds } }, select: { id: true, nombre: true, unidadBase: { select: { simbolo: true } } } })
    ).map((d) => [d.id, { nombre: d.nombre, simbolo: d.unidadBase.simbolo }]),
  );
  // Live preparación on an older ficha version keeps its own ficha (R20).
  const ultimaFichaIds = new Set(receta.items.flatMap((i) => (i.fichas[0] ? [i.fichas[0].id] : [])));
  const fichaIdsDePreparaciones = [...new Set(preparaciones.map((p) => p.fichaTecnicaId).filter((id) => !ultimaFichaIds.has(id)))];
  const fichasDePreparaciones =
    fichaIdsDePreparaciones.length === 0 ? [] : await tx.fichaTecnica.findMany({ where: { tenantId, id: { in: fichaIdsDePreparaciones } }, select: SELECT_FICHA_TOMA });
  const iniciadaIds = preparaciones.filter((p) => p.estado === "INICIADA").map((p) => p.id);
  const insumos =
    iniciadaIds.length === 0
      ? []
      : await tx.insumoPreparacion.findMany({
          where: { tenantId, preparacionId: { in: iniciadaIds } },
          orderBy: [{ preparacionId: "asc" }, { orden: "asc" }],
          select: { preparacionId: true, tipo: true, texto: true },
        });
  // Excludes chosen-but-unneeded rows with cantidad = 0.
  const reservas =
    iniciadaIds.length === 0
      ? []
      : await tx.$queryRaw<
          {
            preparacion_id: string;
            partida_id: string;
            droga_nombre: string;
            lote: string;
            cantidad: string;
            simbolo: string;
            fecha_vencimiento: string | null;
            equivalencia_manual: boolean;
            alcanza: boolean;
          }[]
        >`
          SELECT rs.preparacion_id, rs.partida_id, coalesce(l.droga_nombre, d.nombre::text) AS droga_nombre, p.lote, rs.cantidad::text AS cantidad, u.simbolo,
            p.fecha_vencimiento_vigente::text AS fecha_vencimiento,
            rs.equivalencia_manual,
            (rs.cantidad <= p.cantidad_disponible - (
               SELECT coalesce(sum(o.cantidad), 0)
               FROM fsj.reserva_stock o
               JOIN fsj.preparacion op ON op.tenant_id = o.tenant_id AND op.id = o.preparacion_id AND op.estado = 'INICIADA'
               WHERE o.tenant_id = rs.tenant_id AND o.partida_id = rs.partida_id AND o.preparacion_id <> rs.preparacion_id
             )
             AND (p.fecha_vencimiento_vigente IS NULL OR p.fecha_vencimiento_vigente >= fsj.jornada_actual(rs.tenant_id))) AS alcanza
          FROM fsj.reserva_stock rs
          -- LEFT: the excipiente's reserva has no línea (migration 0092); it is listed last.
          LEFT JOIN fsj.linea_pesaje l ON l.tenant_id = rs.tenant_id AND l.id = rs.linea_pesaje_id
          JOIN fsj.partida p ON p.tenant_id = rs.tenant_id AND p.id = rs.partida_id
          JOIN fsj.droga d ON d.tenant_id = rs.tenant_id AND d.id = p.droga_id
          JOIN fsj.unidad_medida u ON u.id = d.unidad_base_id
          WHERE rs.tenant_id = ${tenantId}::uuid AND rs.preparacion_id = ANY(${iniciadaIds}::uuid[]) AND rs.cantidad > 0
          ORDER BY l.orden ASC NULLS LAST, p.lote ASC
        `;
  const preparacionDe = (itemId: string): ItemDeToma["preparacion"] => {
    const delItem = preparaciones.filter((p) => p.itemRecetaId === itemId);
    const elegida = delItem.find((p) => p.estado === "CONFIRMADA") ?? delItem.find((p) => p.estado === "INICIADA");
    if (!elegida) return null;
    const confirmada = elegida.estado === "CONFIRMADA";
    const propias = confirmada ? [] : reservas.filter((r) => r.preparacion_id === elegida.id);
    const asiento = asientoSistemaDe(elegida);
    return {
      id: elegida.id,
      estado: confirmada ? "CONFIRMADA" : "INICIADA",
      fichaTecnicaId: elegida.fichaTecnicaId,
      reservas: propias.map((r) => ({
        partidaId: r.partida_id,
        drogaNombre: r.droga_nombre,
        lote: r.lote,
        cantidad: r.cantidad,
        unidadSimbolo: r.simbolo,
        fechaVencimiento: r.fecha_vencimiento,
        equivalenciaManual: r.equivalencia_manual,
      })),
      reservaAlcanza: propias.every((r) => r.alcanza),
      excipiente: textoExcipienteUsado(elegida, receta.items.find((i) => i.id === itemId) ?? null, drogasExcipiente),
      insumos: confirmada ? [] : insumos.filter((i) => i.preparacionId === elegida.id).map((i) => ({ tipo: i.tipo, texto: i.texto })),
      etiquetaGenerada: confirmada && elegida.etiqueta !== null,
      asientoSinEfecto: confirmada && asiento !== undefined && (asiento.estado === "ANULADO" || asiento._count.rectificativos > 0),
    };
  };

  return {
    id: receta.id,
    numeroInterno: receta.numeroInterno.toString(),
    estado: receta.estado,
    origen: receta.origen,
    fechaPrescripcion: receta.fechaPrescripcion,
    fechaIngreso: receta.fechaIngreso,
    diagnosticoCodigo: receta.diagnosticoCodigo,
    diagnosticoDescripcion: receta.diagnosticoDescripcion,
    domicilioPaciente: receta.domicilioPaciente,
    pacienteNombre: receta.paciente.nombre,
    pacienteApellido: receta.paciente.apellido,
    medicoNombre: receta.medico.nombre,
    medicoApellido: receta.medico.apellido,
    medicoMatricula: receta.medico.matricula,
    tomadaPorId: receta.tomadaPorId,
    tomadaPorNombre: receta.tomadaPor ? `${receta.tomadaPor.apellido}, ${receta.tomadaPor.nombre}` : null,
    tomadaEn: receta.tomadaEn,
    zonaHoraria: await zonaHorariaTenant(tx, tenantId),
    items: receta.items.map((item) => {
      const preparacion = preparacionDe(item.id);
      const ficha = (preparacion && fichasDePreparaciones.find((f) => f.id === preparacion.fichaTecnicaId)) || item.fichas[0];
      return {
        id: item.id,
        descripcion: item.descripcion,
        formaFarmaceutica: item.formaFarmaceutica,
        cantidadUnidades: item.cantidadUnidades,
        cantidadTotal: item.cantidadTotal ? item.cantidadTotal.toString() : null,
        unidadTotalSimbolo: item.unidadTotal?.simbolo ?? null,
        posologia: item.posologia,
        duracionTratamientoDias: item.duracionTratamientoDias,
        componentes: ordenarComponentes(
          item.componentes.map((c) => ({
            id: c.id,
            drogaNombre: c.droga.nombre,
            sinonimo: c.drogaAlias?.texto ?? null,
            cantidad: c.cantidad ? c.cantidad.toString() : null,
            unidadMedidaSimbolo: simboloParaMostrar(c.modoExpresion, c.unidadMedida.simbolo, c.unidadReferencia?.simbolo ?? null),
            modoExpresion: c.modoExpresion,
            esPrincipioActivo: c.esPrincipioActivo,
            posicion: c.posicion,
          })),
        ),
        ficha: ficha ? fichaDeToma(ficha) : null,
        preparacion,
      };
    }),
  };
}

const SELECT_FICHA_TOMA = {
  id: true,
  version: true,
  generadaEn: true,
  generadaPor: { select: { nombre: true, apellido: true } },
  lineas: {
    orderBy: { orden: "asc" },
    select: {
      drogaId: true,
      drogaNombre: true,
      cantidadTeorica: true,
      excesoAplicado: true,
      cantidadAPesar: true,
      esEnraseManual: true,
      orden: true,
      prescripcion: true,
      unidadMedida: { select: { simbolo: true, factorABase: true, tipoMagnitud: true } },
      droga: { select: { unidadBase: { select: { simbolo: true, factorABase: true, tipoMagnitud: true } } } },
    },
  },
} satisfies Prisma.FichaTecnicaSelect;

function fichaDeToma(ficha: Prisma.FichaTecnicaGetPayload<{ select: typeof SELECT_FICHA_TOMA }>): FichaDeItemToma {
  return {
    id: ficha.id,
    version: ficha.version,
    generadaEn: ficha.generadaEn,
    generadaPorNombre: `${ficha.generadaPor.apellido}, ${ficha.generadaPor.nombre}`,
    lineas: ficha.lineas.map((l) => ({
      drogaId: l.drogaId,
      drogaNombre: l.drogaNombre,
      cantidadTeorica: l.cantidadTeorica ? l.cantidadTeorica.toString() : null,
      excesoAplicado: l.excesoAplicado.toString(),
      cantidadAPesar: l.cantidadAPesar ? l.cantidadAPesar.toString() : null,
      unidadSimbolo: l.unidadMedida.simbolo,
      esEnraseManual: l.esEnraseManual,
      orden: l.orden,
      prescripcion: l.prescripcion,
      unidad: { factorABase: l.unidadMedida.factorABase.toString(), tipoMagnitud: l.unidadMedida.tipoMagnitud },
      unidadStock: { simbolo: l.droga.unidadBase.simbolo, factorABase: l.droga.unidadBase.factorABase.toString(), tipoMagnitud: l.droga.unidadBase.tipoMagnitud },
    })),
  };
}

// Type alias (not interface) so it serializes into audit JSON as is.
export type PesadaBorrador = {
  lineaPesajeId: string;
  partidaIds: string[];
  cantidadReal: string | null;
  cantidadManual: string | null;
  motivoAperturaAdicional: string | null;
};

export async function getBorradoresDeFicha(tx: Prisma.TransactionClient, tenantId: string, fichaTecnicaId: string): Promise<Map<string, PesadaBorrador>> {
  const lineas = await tx.lineaPesaje.findMany({ where: { tenantId, fichaTecnicaId }, select: { id: true } });
  const rows = await tx.pesadaBorrador.findMany({ where: { tenantId, lineaPesajeId: { in: lineas.map((l) => l.id) } } });
  return new Map(
    rows.map((r) => [
      r.lineaPesajeId,
      {
        lineaPesajeId: r.lineaPesajeId,
        partidaIds: r.partidaIds,
        cantidadReal: r.cantidadReal?.toString() ?? null,
        cantidadManual: r.cantidadManual?.toString() ?? null,
        motivoAperturaAdicional: r.motivoAperturaAdicional,
      },
    ]),
  );
}

export async function getLineaParaBorrador(tx: Prisma.TransactionClient, tenantId: string, lineaPesajeId: string): Promise<{ drogaId: string; fichaTecnicaId: string } | null> {
  return tx.lineaPesaje.findUnique({ where: { id: lineaPesajeId, tenantId }, select: { drogaId: true, fichaTecnicaId: true } });
}

export async function getDrogaDePartidas(tx: Prisma.TransactionClient, tenantId: string, partidaIds: readonly string[]): Promise<Map<string, string>> {
  const rows = await tx.partida.findMany({ where: { tenantId, id: { in: [...partidaIds] } }, select: { id: true, drogaId: true } });
  return new Map(rows.map((r) => [r.id, r.drogaId]));
}

export async function upsertBorradorPesada(
  tx: Prisma.TransactionClient,
  input: PesadaBorrador & { tenantId: string; actualizadoPorId: string },
): Promise<PesadaBorrador | null> {
  const where = { tenantId_lineaPesajeId: { tenantId: input.tenantId, lineaPesajeId: input.lineaPesajeId } };
  const anterior = await tx.pesadaBorrador.findUnique({ where });
  const data = {
    partidaIds: input.partidaIds,
    cantidadReal: input.cantidadReal,
    cantidadManual: input.cantidadManual,
    motivoAperturaAdicional: input.motivoAperturaAdicional,
    actualizadoPorId: input.actualizadoPorId,
    actualizadoEn: new Date(),
  };
  await tx.pesadaBorrador.upsert({ where, create: { tenantId: input.tenantId, lineaPesajeId: input.lineaPesajeId, ...data }, update: data });
  return anterior
    ? {
        lineaPesajeId: anterior.lineaPesajeId,
        partidaIds: anterior.partidaIds,
        cantidadReal: anterior.cantidadReal?.toString() ?? null,
        cantidadManual: anterior.cantidadManual?.toString() ?? null,
        motivoAperturaAdicional: anterior.motivoAperturaAdicional,
      }
    : null;
}

// Excipiente (openspec/specs/excipiente-preparacion/spec.md)

/** A droga of clase EXCIPIENTE the toma may choose: its unidad base is the unit of the quantity. */
export interface ExcipienteParaToma {
  id: string;
  nombre: string;
  unidadSimbolo: string;
  /** The unidad base, to subtract the drogas' weight from the c.s.p. in the toma (only a MASA one). */
  unidad: { factorABase: string; tipoMagnitud: string };
  /** Vigente synonyms: the buscador finds the excipiente by them too, like every droga buscador (`filtrarOpciones`). */
  sinonimos: string[];
  /**
   * The stock the reserva could draw from (unidad base): the not-vencido lots' balance minus what other INICIADA
   * preparaciones reserved, so the ficha warns of a shortage before "Marcar como preparada" (like a droga's línea).
   */
  disponible: string;
}

/** A droga of clase EXCIPIENTE or MATERIAL the toma may choose as an insumo (openspec/specs/insumos-preparacion/spec.md). */
export interface InsumoParaToma extends ExcipienteParaToma {
  clase: "EXCIPIENTE" | "MATERIAL";
}

/** Per droga, the balance of its lots not vencidos at `jornada`, minus what other INICIADA preparaciones reserved. */
async function disponiblesPorDroga(tx: Prisma.TransactionClient, tenantId: string, drogaIds: readonly string[], jornada: string): Promise<Map<string, string>> {
  if (drogaIds.length === 0) return new Map();
  const rows = await tx.$queryRaw<{ droga_id: string; disponible: string }[]>`
    SELECT p.droga_id, sum(greatest(p.cantidad_disponible - r.reservado, 0))::text AS disponible
    FROM fsj.partida p
    ${reservadoPorOtrasSql(null)}
    WHERE p.tenant_id = ${tenantId}::uuid AND p.droga_id = ANY(${drogaIds as string[]}::uuid[])
      AND (p.fecha_vencimiento_vigente IS NULL OR p.fecha_vencimiento_vigente >= ${jornada}::date)
    GROUP BY p.droga_id
  `;
  return new Map(rows.map((r) => [r.droga_id, r.disponible]));
}

/** The vigente drogas of `clases`, by name, with their vigente synonyms and available stock at `jornada`. */
async function listDrogasParaToma(tx: Prisma.TransactionClient, tenantId: string, clases: ("EXCIPIENTE" | "MATERIAL")[], jornada: string): Promise<InsumoParaToma[]> {
  const rows = await tx.droga.findMany({
    where: { tenantId, clase: { in: clases }, fechaBaja: null },
    orderBy: { nombre: "asc" },
    select: { id: true, nombre: true, clase: true, unidadBase: { select: { simbolo: true, factorABase: true, tipoMagnitud: true } } },
  });
  const sinonimos = await listSinonimosVigentes(
    tx,
    tenantId,
    rows.map((r) => r.id),
  );
  const disponibles = await disponiblesPorDroga(
    tx,
    tenantId,
    rows.map((r) => r.id),
    jornada,
  );
  return rows.map((r) => ({
    id: r.id,
    nombre: r.nombre,
    clase: r.clase === "MATERIAL" ? "MATERIAL" : "EXCIPIENTE",
    unidadSimbolo: r.unidadBase.simbolo,
    unidad: { factorABase: r.unidadBase.factorABase.toString(), tipoMagnitud: r.unidadBase.tipoMagnitud },
    sinonimos: sinonimos.get(r.id) ?? [],
    disponible: disponibles.get(r.id) ?? "0",
  }));
}

export async function listExcipientesParaToma(tx: Prisma.TransactionClient, tenantId: string, jornada: string): Promise<ExcipienteParaToma[]> {
  return (await listDrogasParaToma(tx, tenantId, ["EXCIPIENTE"], jornada)).map(({ id, nombre, unidadSimbolo, unidad, sinonimos, disponible }) => ({
    id,
    nombre,
    unidadSimbolo,
    unidad,
    sinonimos,
    disponible,
  }));
}

export async function listInsumosParaToma(tx: Prisma.TransactionClient, tenantId: string, jornada: string): Promise<InsumoParaToma[]> {
  return listDrogasParaToma(tx, tenantId, ["MATERIAL"], jornada);
}

export async function getDrogaExcipiente(
  tx: Prisma.TransactionClient,
  tenantId: string,
  drogaId: string,
): Promise<{
  id: string;
  nombre: string;
  clase: ClaseDroga;
  esExcipiente: boolean;
  vigente: boolean;
  unidadSimbolo: string;
  unidad: { factorABase: string; tipoMagnitud: string };
} | null> {
  const droga = await tx.droga.findUnique({
    where: { id: drogaId, tenantId },
    select: { id: true, nombre: true, clase: true, fechaBaja: true, unidadBase: { select: { simbolo: true, factorABase: true, tipoMagnitud: true } } },
  });
  return droga
    ? {
        id: droga.id,
        nombre: droga.nombre,
        clase: droga.clase,
        esExcipiente: droga.clase === "EXCIPIENTE",
        vigente: droga.fechaBaja === null,
        unidadSimbolo: droga.unidadBase.simbolo,
        unidad: { factorABase: droga.unidadBase.factorABase.toString(), tipoMagnitud: droga.unidadBase.tipoMagnitud },
      }
    : null;
}

// Type alias so it serializes into audit JSON as is.
export type ExcipienteBorrador = {
  drogaId: string | null;
  cantidad: string | null;
  porUnidad: boolean;
};

function textoExcipienteUsado(
  preparacion: {
    excipienteTexto: string | null;
    excipienteDrogaId: string | null;
    excipienteCantidad: Prisma.Decimal | null;
    excipienteCantidadPorUnidad: Prisma.Decimal | null;
  },
  item: { formaFarmaceutica: string; cantidadUnidades: number; fraccionDosisPorUnidad: Prisma.Decimal } | null,
  drogas: Map<string, { nombre: string; simbolo: string }>,
): string | null {
  const droga = preparacion.excipienteDrogaId ? drogas.get(preparacion.excipienteDrogaId) : undefined;
  if (!droga || !preparacion.excipienteCantidad) return preparacion.excipienteTexto;
  const total = `${droga.nombre} ${formatNumero(preparacion.excipienteCantidad.toString())} ${droga.simbolo}`;
  const porUnidad = preparacion.excipienteCantidadPorUnidad;
  const unidades = item
    ? unidadesDelItem({ formaFarmaceutica: item.formaFarmaceutica, cantidadUnidades: item.cantidadUnidades, fraccionDosisPorUnidad: item.fraccionDosisPorUnidad.toString() })
    : null;
  if (!porUnidad || !unidades) return total;
  return `${total} (${textoDesglosePorUnidad(porUnidad.toString(), droga.simbolo, unidades.cantidad, unidades.plural)})`;
}

export async function getExcipienteBorrador(tx: Prisma.TransactionClient, tenantId: string, fichaTecnicaId: string): Promise<ExcipienteBorrador | null> {
  const row = await tx.excipienteBorrador.findUnique({ where: { tenantId_fichaTecnicaId: { tenantId, fichaTecnicaId } } });
  return row ? { drogaId: row.drogaId, cantidad: row.cantidad?.toString() ?? null, porUnidad: row.porUnidad } : null;
}

export async function upsertExcipienteBorrador(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; fichaTecnicaId: string; actualizadoPorId: string } & ExcipienteBorrador,
): Promise<ExcipienteBorrador | null> {
  const anterior = await getExcipienteBorrador(tx, input.tenantId, input.fichaTecnicaId);
  const data = { drogaId: input.drogaId, cantidad: input.cantidad, porUnidad: input.porUnidad, actualizadoPorId: input.actualizadoPorId, actualizadoEn: new Date() };
  await tx.excipienteBorrador.upsert({
    where: { tenantId_fichaTecnicaId: { tenantId: input.tenantId, fichaTecnicaId: input.fichaTecnicaId } },
    create: { tenantId: input.tenantId, fichaTecnicaId: input.fichaTecnicaId, ...data },
    update: data,
  });
  return anterior;
}

export async function getExcipienteDePreparacion(
  tx: Prisma.TransactionClient,
  tenantId: string,
  preparacionId: string,
): Promise<{ drogaId: string; drogaNombre: string; cantidad: string; unidadSimbolo: string } | null> {
  const preparacion = await tx.preparacion.findUnique({ where: { id: preparacionId, tenantId }, select: { excipienteDrogaId: true, excipienteCantidad: true } });
  if (!preparacion?.excipienteDrogaId || !preparacion.excipienteCantidad) return null;
  const droga = await getDrogaExcipiente(tx, tenantId, preparacion.excipienteDrogaId);
  if (!droga) return null;
  return { drogaId: droga.id, drogaNombre: droga.nombre, cantidad: preparacion.excipienteCantidad.toString(), unidadSimbolo: droga.unidadSimbolo };
}

export async function setExcipienteEstructurado(
  tx: Prisma.TransactionClient,
  tenantId: string,
  preparacionId: string,
  excipiente: { drogaId: string; cantidad: string; cantidadPorUnidad: string | null; texto: string },
): Promise<void> {
  await tx.preparacion.update({
    where: { id: preparacionId, tenantId },
    data: {
      excipienteDrogaId: excipiente.drogaId,
      excipienteCantidad: excipiente.cantidad,
      excipienteCantidadPorUnidad: excipiente.cantidadPorUnidad,
      excipienteTexto: excipiente.texto,
    },
  });
}

export async function listReservasSinLinea(
  tx: Prisma.TransactionClient,
  tenantId: string,
  preparacionId: string,
  drogaId?: string,
): Promise<{ partidaId: string; drogaId: string; cantidad: string }[]> {
  const rows = await tx.$queryRaw<{ partida_id: string; droga_id: string; cantidad: string }[]>`
    SELECT rs.partida_id, p.droga_id, rs.cantidad::text AS cantidad
    FROM fsj.reserva_stock rs
    JOIN fsj.partida p ON p.tenant_id = rs.tenant_id AND p.id = rs.partida_id
    WHERE rs.tenant_id = ${tenantId}::uuid AND rs.preparacion_id = ${preparacionId}::uuid AND rs.linea_pesaje_id IS NULL
    ORDER BY rs.partida_id ASC
  `;
  return rows
    .map((r) => ({ partidaId: r.partida_id, drogaId: r.droga_id, cantidad: r.cantidad }))
    .filter((r) => drogaId === undefined || r.drogaId === drogaId);
}

export async function insertReservasSinLinea(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; preparacionId: string; reservadaPorId: string; partes: readonly { partidaId: string; cantidad: string }[] },
): Promise<void> {
  if (input.partes.length === 0) return;
  await tx.reservaStock.createMany({
    data: input.partes.map((p) => ({
      tenantId: input.tenantId,
      preparacionId: input.preparacionId,
      lineaPesajeId: null,
      partidaId: p.partidaId,
      cantidad: p.cantidad,
      reservadaPorId: input.reservadaPorId,
    })),
  });
}

export async function deleteReservasSinLinea(tx: Prisma.TransactionClient, tenantId: string, preparacionId: string, drogaId: string): Promise<void> {
  const partidaIds = (await listReservasSinLinea(tx, tenantId, preparacionId, drogaId)).map((r) => r.partidaId);
  if (partidaIds.length === 0) return;
  await tx.reservaStock.deleteMany({ where: { tenantId, preparacionId, lineaPesajeId: null, partidaId: { in: partidaIds } } });
}

// Type alias so it serializes into audit JSON as is.
export type InsumoBorradorFila = {
  tipo: TipoInsumo;
  drogaId: string | null;
  cantidad: string | null;
};

export async function listInsumosBorrador(tx: Prisma.TransactionClient, tenantId: string, fichaTecnicaId: string): Promise<InsumoBorradorFila[]> {
  const rows = await tx.insumoBorrador.findMany({
    where: { tenantId, fichaTecnicaId },
    orderBy: { orden: "asc" },
    select: { tipo: true, drogaId: true, cantidad: true },
  });
  return rows.map((r) => ({ tipo: r.tipo, drogaId: r.drogaId, cantidad: r.cantidad?.toString() ?? null }));
}

export async function reemplazarInsumosBorrador(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; fichaTecnicaId: string; insumos: readonly InsumoBorradorFila[]; actualizadoPorId: string },
): Promise<InsumoBorradorFila[]> {
  const anterior = await listInsumosBorrador(tx, input.tenantId, input.fichaTecnicaId);
  await tx.insumoBorrador.deleteMany({ where: { tenantId: input.tenantId, fichaTecnicaId: input.fichaTecnicaId } });
  if (input.insumos.length > 0) {
    await tx.insumoBorrador.createMany({
      data: input.insumos.map((insumo, orden) => ({
        tenantId: input.tenantId,
        fichaTecnicaId: input.fichaTecnicaId,
        tipo: insumo.tipo,
        orden,
        drogaId: insumo.drogaId,
        cantidad: insumo.cantidad,
        actualizadoPorId: input.actualizadoPorId,
      })),
    });
  }
  return anterior;
}

export async function getFormaDeItemDeFicha(
  tx: Prisma.TransactionClient,
  tenantId: string,
  fichaTecnicaId: string,
): Promise<ItemDosificable | null> {
  const ficha = await tx.fichaTecnica.findUnique({
    where: { id: fichaTecnicaId, tenantId },
    select: { itemReceta: { select: { formaFarmaceutica: true, cantidadUnidades: true, fraccionDosisPorUnidad: true } } },
  });
  if (!ficha) return null;
  const item = ficha.itemReceta;
  return { formaFarmaceutica: item.formaFarmaceutica, cantidadUnidades: item.cantidadUnidades, fraccionDosisPorUnidad: item.fraccionDosisPorUnidad.toString() };
}

export interface InsumoDePreparacion {
  tipo: TipoInsumo;
  drogaId: string;
  drogaNombre: string;
  clase: ClaseDroga;
  cantidad: string;
  unidadSimbolo: string;
  texto: string;
}

/** Must be called while INICIADA (INV-P08 DB trigger refuses otherwise). */
export async function insertInsumosPreparacion(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; preparacionId: string; insumos: readonly { tipo: TipoInsumo; drogaId: string; cantidad: string; texto: string }[] },
): Promise<void> {
  if (input.insumos.length === 0) return;
  await tx.insumoPreparacion.createMany({
    data: input.insumos.map((insumo, orden) => ({ tenantId: input.tenantId, preparacionId: input.preparacionId, orden, ...insumo })),
  });
}

export async function listInsumosDePreparacion(tx: Prisma.TransactionClient, tenantId: string, preparacionId: string): Promise<InsumoDePreparacion[]> {
  const rows = await tx.insumoPreparacion.findMany({
    where: { tenantId, preparacionId },
    orderBy: { orden: "asc" },
    select: { tipo: true, drogaId: true, cantidad: true, texto: true },
  });
  if (rows.length === 0) return [];
  const drogas = await tx.droga.findMany({
    where: { tenantId, id: { in: rows.map((r) => r.drogaId) } },
    select: { id: true, nombre: true, clase: true, unidadBase: { select: { simbolo: true } } },
  });
  return rows.flatMap((r) => {
    const droga = drogas.find((d) => d.id === r.drogaId);
    return droga
      ? [{ tipo: r.tipo, drogaId: r.drogaId, drogaNombre: droga.nombre, clase: droga.clase, cantidad: r.cantidad.toString(), unidadSimbolo: droga.unidadBase.simbolo, texto: r.texto }]
      : [];
  });
}

export async function getPreparacionVivaDeFicha(
  tx: Prisma.TransactionClient,
  tenantId: string,
  fichaTecnicaId: string,
): Promise<{ id: string; estado: "INICIADA" | "CONFIRMADA" } | null> {
  const rows = await tx.preparacion.findMany({
    where: { tenantId, fichaTecnicaId, estado: { in: ["INICIADA", "CONFIRMADA"] } },
    select: { id: true, estado: true },
  });
  const viva = rows.find((r) => r.estado === "CONFIRMADA") ?? rows[0];
  return viva ? { id: viva.id, estado: viva.estado as "INICIADA" | "CONFIRMADA" } : null;
}

export interface EgresoDeLineaPesaje {
  lineaPesajeId: string;
  lote: string;
  cantidad: string;
  unidadSimbolo: string;
  potenciaAplicada: string | null;
  actividadAplicada: string | null;
  equivalenciaManual: boolean;
}

export async function listEgresosDeLineasDePreparacion(tx: Prisma.TransactionClient, tenantId: string, preparacionId: string): Promise<EgresoDeLineaPesaje[]> {
  const rows = await tx.movimientoStock.findMany({
    where: { tenantId, preparacionId, tipo: "EGRESO_PREPARACION", lineaPesajeId: { not: null } },
    orderBy: [{ registradoEn: "asc" }, { id: "asc" }],
    select: {
      lineaPesajeId: true,
      cantidad: true,
      potenciaAplicada: true,
      actividadAplicada: true,
      equivalenciaManual: true,
      partida: { select: { lote: true, droga: { select: { unidadBase: { select: { simbolo: true } } } } } },
    },
  });
  return rows.map((r) => ({
    lineaPesajeId: r.lineaPesajeId!,
    lote: r.partida.lote,
    cantidad: r.cantidad.abs().toString(),
    unidadSimbolo: r.partida.droga.unidadBase.simbolo,
    potenciaAplicada: r.potenciaAplicada?.toString() ?? null,
    actividadAplicada: r.actividadAplicada?.toString() ?? null,
    equivalenciaManual: r.equivalenciaManual,
  }));
}
