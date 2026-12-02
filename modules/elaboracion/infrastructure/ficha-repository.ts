/**
 * Repository for `fsj.ficha_tecnica` and `fsj.linea_pesaje` (runs inside caller's transaction).
 * `lockItemRecetaParaFicha` locks the parent `item_receta` row `FOR UPDATE` before `getMaxVersionFicha`
 * so concurrent generations serialize and cannot collide on `UNIQUE (tenant_id, item_receta_id, version)`.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { UnidadMedidaRef, LineaPesajeCalculada, FormaFarmaceutica, ModoExpresion } from "../domain/calcular-ficha-tecnica";
import type { LineaPesajeGuardada } from "../domain/ficha-no-generable";
import { unidadRef } from "./unidad-ref";

export interface ItemParaFicha {
  id: string;
  recetaId: string;
  formaFarmaceutica: FormaFarmaceutica;
  cantidadTotal: string | null;
  unidadTotal: UnidadMedidaRef | null;
  cantidadUnidades: number;
  fraccionDosisPorUnidad: string;
}

/** Locks `item_receta` `FOR UPDATE`; must run before `getMaxVersionFicha`. Returns `false` if missing or wrong tenant. */
export async function lockItemRecetaParaFicha(tx: Prisma.TransactionClient, tenantId: string, itemRecetaId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.item_receta WHERE id = ${itemRecetaId}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE
  `;
  return rows.length === 1;
}

export async function getItemParaFicha(tx: Prisma.TransactionClient, tenantId: string, itemRecetaId: string): Promise<ItemParaFicha | null> {
  const item = await tx.itemReceta.findUnique({
    where: { id: itemRecetaId, tenantId },
    select: {
      id: true,
      recetaId: true,
      formaFarmaceutica: true,
      cantidadTotal: true,
      cantidadUnidades: true,
      fraccionDosisPorUnidad: true,
      unidadTotalId: true,
      unidadTotal: { select: { id: true, tipoMagnitud: true, factorABase: true, simbolo: true } },
    },
  });
  if (!item) return null;

  return {
    id: item.id,
    recetaId: item.recetaId,
    formaFarmaceutica: item.formaFarmaceutica as FormaFarmaceutica,
    cantidadTotal: item.cantidadTotal ? item.cantidadTotal.toString() : null,
    unidadTotal: item.unidadTotal
      ? unidadRef(item.unidadTotal)
      : null,
    cantidadUnidades: item.cantidadUnidades,
    fraccionDosisPorUnidad: item.fraccionDosisPorUnidad.toString(),
  };
}

export interface ComponenteParaFicha {
  drogaId: string;
  drogaNombre: string;
  cantidad: string | null;
  unidadMedida: UnidadMedidaRef;
  modoExpresion: ModoExpresion;
  unidadReferencia: UnidadMedidaRef | null;
  /** 0-based load order; null for legacy rows. */
  posicion: number | null;
}

/** The item's componentes, unordered -- `calcularFichaTecnica` sorts them (`ordenarComponentes`). */
export async function getComponentesParaFicha(tx: Prisma.TransactionClient, tenantId: string, itemRecetaId: string): Promise<ComponenteParaFicha[]> {
  const rows = await tx.componenteItemReceta.findMany({
    where: { tenantId, itemRecetaId },
    select: {
      drogaId: true,
      cantidad: true,
      modoExpresion: true,
      posicion: true,
      droga: { select: { nombre: true } },
      drogaAlias: { select: { texto: true } },
      unidadMedida: { select: { id: true, tipoMagnitud: true, factorABase: true, simbolo: true } },
      unidadReferencia: { select: { id: true, tipoMagnitud: true, factorABase: true, simbolo: true } },
    },
  });

  return rows.map((r) => ({
    drogaId: r.drogaId,
    // Preserve the synonym the receta was loaded with.
    drogaNombre: r.drogaAlias?.texto ?? r.droga.nombre,
    cantidad: r.cantidad ? r.cantidad.toString() : null,
    unidadMedida: unidadRef(r.unidadMedida),
    modoExpresion: r.modoExpresion as ModoExpresion,
    posicion: r.posicion,
    unidadReferencia: r.unidadReferencia ? unidadRef(r.unidadReferencia) : null,
  }));
}

export async function getLineasUltimaFicha(
  tx: Prisma.TransactionClient,
  tenantId: string,
  itemRecetaId: string,
): Promise<{ id: string; version: number; lineas: LineaPesajeGuardada[] } | null> {
  const ficha = await tx.fichaTecnica.findFirst({
    where: { tenantId, itemRecetaId },
    orderBy: { version: "desc" },
    select: {
      id: true,
      version: true,
      lineas: {
        select: { drogaId: true, cantidadTeorica: true, excesoAplicado: true, cantidadAPesar: true, unidadMedidaId: true, esEnraseManual: true, prescripcion: true },
      },
    },
  });
  if (!ficha) return null;
  return {
    id: ficha.id,
    version: ficha.version,
    lineas: ficha.lineas.map((l) => ({
      drogaId: l.drogaId,
      cantidadTeorica: l.cantidadTeorica ? l.cantidadTeorica.toString() : null,
      excesoAplicado: l.excesoAplicado.toString(),
      cantidadAPesar: l.cantidadAPesar ? l.cantidadAPesar.toString() : null,
      unidadMedidaId: l.unidadMedidaId,
      esEnraseManual: l.esEnraseManual,
      prescripcion: l.prescripcion,
    })),
  };
}

/** Must be called after `lockItemRecetaParaFicha` in the same transaction. */
export async function getMaxVersionFicha(tx: Prisma.TransactionClient, tenantId: string, itemRecetaId: string): Promise<number> {
  const rows = await tx.$queryRaw<{ max_version: number }[]>`
    SELECT COALESCE(MAX(version), 0)::int AS max_version
    FROM fsj.ficha_tecnica
    WHERE tenant_id = ${tenantId}::uuid AND item_receta_id = ${itemRecetaId}::uuid
  `;
  return rows[0]?.max_version ?? 0;
}

/**
 * Returns the live preparación state (at most one per item). Read after `lockItemRecetaParaFicha`
 * to serialize against stock reservation (`openspec/specs/reserva-stock-preparacion/spec.md` R20).
 */
export async function estadoPreparacionVivaDeItem(tx: Prisma.TransactionClient, tenantId: string, itemRecetaId: string): Promise<"INICIADA" | "CONFIRMADA" | null> {
  const viva = await tx.preparacion.findFirst({
    where: { tenantId, itemRecetaId, estado: { in: ["INICIADA", "CONFIRMADA"] } },
    orderBy: { estado: "desc" },
    select: { estado: true },
  });
  return viva ? (viva.estado === "CONFIRMADA" ? "CONFIRMADA" : "INICIADA") : null;
}

export interface NuevaFichaInput {
  tenantId: string;
  itemRecetaId: string;
  version: number;
  generadaPorId: string;
  lineas: LineaPesajeCalculada[];
}

export async function insertFichaConLineas(tx: Prisma.TransactionClient, input: NuevaFichaInput): Promise<{ id: string; version: number }> {
  const ficha = await tx.fichaTecnica.create({
    data: {
      tenantId: input.tenantId,
      itemRecetaId: input.itemRecetaId,
      version: input.version,
      generadaPorId: input.generadaPorId,
    },
    select: { id: true, version: true },
  });

  for (const linea of input.lineas) {
    await tx.lineaPesaje.create({
      data: {
        tenantId: input.tenantId,
        fichaTecnicaId: ficha.id,
        drogaId: linea.drogaId,
        drogaNombre: linea.drogaNombre,
        cantidadTeorica: linea.cantidadTeorica ? linea.cantidadTeorica.toString() : null,
        excesoAplicado: linea.excesoAplicado.toString(),
        cantidadAPesar: linea.cantidadAPesar ? linea.cantidadAPesar.toString() : null,
        unidadMedidaId: linea.unidadMedida.id,
        esEnraseManual: linea.esEnraseManual,
        orden: linea.orden,
        prescripcion: linea.prescripcion ?? null,
      },
    });
  }

  return { id: ficha.id, version: ficha.version };
}

/**
 * Carries toma drafts from the previous ficha version to the new one when regenerating after a receta edit:
 * excipiente/insumos copy as-is (clearing per-unit weight if `porUnidadValido` became false);
 * pesada drafts match n-th line per droga, keeping `cantidad_real` only if target amount/unit is unchanged.
 */
export async function trasladarBorradoresDeFicha(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; fichaNuevaId: string; porUnidadValido: boolean },
): Promise<void> {
  const { tenantId, fichaNuevaId } = input;
  const anterior = await tx.$queryRaw<{ id: string }[]>`
    SELECT a.id
    FROM fsj.ficha_tecnica n
    JOIN fsj.ficha_tecnica a ON a.tenant_id = n.tenant_id AND a.item_receta_id = n.item_receta_id AND a.version < n.version
    WHERE n.tenant_id = ${tenantId}::uuid AND n.id = ${fichaNuevaId}::uuid
    ORDER BY a.version DESC
    LIMIT 1
  `;
  const fichaAnteriorId = anterior[0]?.id;
  if (!fichaAnteriorId) return;

  await tx.$executeRaw`
    INSERT INTO fsj.excipiente_borrador (tenant_id, ficha_tecnica_id, droga_id, cantidad, por_unidad, actualizado_por_id, actualizado_en)
    SELECT e.tenant_id, ${fichaNuevaId}::uuid, e.droga_id,
      CASE WHEN e.por_unidad AND NOT ${input.porUnidadValido} THEN NULL ELSE e.cantidad END,
      e.por_unidad AND ${input.porUnidadValido},
      e.actualizado_por_id, e.actualizado_en
    FROM fsj.excipiente_borrador e
    WHERE e.tenant_id = ${tenantId}::uuid AND e.ficha_tecnica_id = ${fichaAnteriorId}::uuid
    ON CONFLICT DO NOTHING
  `;
  await tx.$executeRaw`
    INSERT INTO fsj.insumo_borrador (tenant_id, ficha_tecnica_id, tipo, orden, droga_id, cantidad, actualizado_por_id, actualizado_en)
    SELECT i.tenant_id, ${fichaNuevaId}::uuid, i.tipo, i.orden, i.droga_id, i.cantidad, i.actualizado_por_id, i.actualizado_en
    FROM fsj.insumo_borrador i
    WHERE i.tenant_id = ${tenantId}::uuid AND i.ficha_tecnica_id = ${fichaAnteriorId}::uuid
    ON CONFLICT DO NOTHING
  `;
  await tx.$executeRaw`
    WITH viejas AS (
      SELECT l.id, l.droga_id, l.cantidad_a_pesar, l.unidad_medida_id, l.es_enrase_manual,
        row_number() OVER (PARTITION BY l.droga_id ORDER BY l.orden) AS n
      FROM fsj.linea_pesaje l
      WHERE l.tenant_id = ${tenantId}::uuid AND l.ficha_tecnica_id = ${fichaAnteriorId}::uuid
    ), nuevas AS (
      SELECT l.id, l.droga_id, l.cantidad_a_pesar, l.unidad_medida_id, l.es_enrase_manual,
        row_number() OVER (PARTITION BY l.droga_id ORDER BY l.orden) AS n
      FROM fsj.linea_pesaje l
      WHERE l.tenant_id = ${tenantId}::uuid AND l.ficha_tecnica_id = ${fichaNuevaId}::uuid
    )
    INSERT INTO fsj.pesada_borrador (tenant_id, linea_pesaje_id, partida_ids, cantidad_real, cantidad_manual, motivo_apertura_adicional, actualizado_por_id, actualizado_en)
    SELECT b.tenant_id, nu.id, b.partida_ids,
      CASE WHEN NOT nu.es_enrase_manual AND NOT v.es_enrase_manual AND nu.unidad_medida_id = v.unidad_medida_id
             AND nu.cantidad_a_pesar = v.cantidad_a_pesar THEN b.cantidad_real END,
      CASE WHEN nu.es_enrase_manual AND v.es_enrase_manual THEN b.cantidad_manual END,
      b.motivo_apertura_adicional, b.actualizado_por_id, b.actualizado_en
    FROM fsj.pesada_borrador b
    JOIN viejas v ON v.id = b.linea_pesaje_id
    JOIN nuevas nu ON nu.droga_id = v.droga_id AND nu.n = v.n
    WHERE b.tenant_id = ${tenantId}::uuid
    ON CONFLICT DO NOTHING
  `;
}
