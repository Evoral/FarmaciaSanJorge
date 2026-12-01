import { ETIQUETA_ELABORADO_EN_FARMACIA, ETIQUETA_SIN_PROVEEDOR } from "@/shared/labels/enum-labels";
import { Prisma } from "@/generated/prisma/client";
import { mismaMagnitud, type UnidadDeConversion } from "@/shared/decimal/convertir-unidad";
import type { UnidadFormato } from "@/shared/format/cantidad";
import type { TipoVencimientoPreparado } from "../domain/vencimiento";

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
export function reservadoPorOtrasSql(preparacionPropiaId: string | null): Prisma.Sql {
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

/** Non-DROGA lines are excluded from the libro recetario. */
export async function getDrogaTipoControl(
  tx: Prisma.TransactionClient,
  tenantId: string,
  drogaId: string,
): Promise<{ tipoControl: string; clase: string; nombre: string; unidadBaseId: string } | null> {
  const droga = await tx.droga.findUnique({ where: { id: drogaId, tenantId }, select: { tipoControl: true, clase: true, nombre: true, unidadBaseId: true } });
  return droga;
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
