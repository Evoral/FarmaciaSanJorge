import type { Prisma } from "@/generated/prisma/client";
import type { EstadoReceta, FormaFarmaceutica, ModoExpresion, OrigenReceta } from "../domain/receta";

export interface NuevoComponenteInput {
  drogaId: string;
  cantidad: string | null;
  unidadMedidaId: string;
  modoExpresion: ModoExpresion;
  unidadReferenciaId?: string | null;
  esPrincipioActivo: boolean;
  drogaAliasId?: string | null;
}

export interface NuevoItemInput {
  descripcion: string | null;
  formaFarmaceutica: FormaFarmaceutica;
  cantidadUnidades: number;
  fraccionDosisPorUnidad: string;
  cantidadTotal: string | null;
  unidadTotalId: string | null;
  observaciones: string | null;
  posologia: string | null;
  duracionTratamientoDias: number | null;
  componentes: NuevoComponenteInput[];
}

export interface NuevaRecetaInput {
  tenantId: string;
  pacienteId: string;
  medicoId: string;
  fechaPrescripcion: string;
  origen: OrigenReceta;
  registradaPorId: string;
  diagnosticoCodigo: string | null;
  diagnosticoDescripcion: string | null;
  domicilioPaciente: string | null;
  domicilioEntrega: string | null;
  pagada?: boolean;
  emisor?: string | null;
  nroRecetaEmisor?: string | null;
  urlVerificacion?: string | null;
  fechaValidaDesde?: string | null;
  envioId?: string | null;
  items: NuevoItemInput[];
}

async function insertComponentes(
  tx: Prisma.TransactionClient,
  tenantId: string,
  itemRecetaId: string,
  componentes: NuevoComponenteInput[],
): Promise<void> {
  // `posicion` preserves the form's row order for etiqueta and ficha.
  for (const [posicion, c] of componentes.entries()) {
    await tx.componenteItemReceta.create({
      data: {
        tenantId,
        itemRecetaId,
        posicion,
        drogaId: c.drogaId,
        cantidad: c.cantidad,
        unidadMedidaId: c.unidadMedidaId,
        modoExpresion: c.modoExpresion,
        unidadReferenciaId: c.unidadReferenciaId ?? null,
        esPrincipioActivo: c.esPrincipioActivo,
        drogaAliasId: c.drogaAliasId ?? null,
      },
    });
  }
}

export async function buscarRecetaPorEnvio(tx: Prisma.TransactionClient, tenantId: string, envioId: string): Promise<{ id: string; numeroInterno: string } | null> {
  const row = await tx.receta.findFirst({ where: { tenantId, envioId }, select: { id: true, numeroInterno: true } });
  return row ? { id: row.id, numeroInterno: row.numeroInterno.toString() } : null;
}

export async function insertRecetaConItems(tx: Prisma.TransactionClient, input: NuevaRecetaInput): Promise<{ id: string; numeroInterno: string }> {
  const receta = await tx.receta.create({
    data: {
      tenantId: input.tenantId,
      // `numero_interno` is overwritten by DB trigger `fsj.receta_asignar_numero_interno()`.
      numeroInterno: 0,
      pacienteId: input.pacienteId,
      medicoId: input.medicoId,
      fechaPrescripcion: new Date(`${input.fechaPrescripcion}T00:00:00Z`),
      origen: input.origen,
      registradaPorId: input.registradaPorId,
      diagnosticoCodigo: input.diagnosticoCodigo,
      diagnosticoDescripcion: input.diagnosticoDescripcion,
      domicilioPaciente: input.domicilioPaciente,
      domicilioEntrega: input.domicilioEntrega,
      ...(input.pagada ? { pagada: true, pagadaEn: new Date(), pagadaPorId: input.registradaPorId } : {}),
      emisor: input.emisor ?? null,
      nroRecetaEmisor: input.nroRecetaEmisor ?? null,
      urlVerificacion: input.urlVerificacion ?? null,
      fechaValidaDesde: input.fechaValidaDesde ? new Date(`${input.fechaValidaDesde}T00:00:00Z`) : null,
      envioId: input.envioId ?? null,
    },
    select: { id: true, numeroInterno: true },
  });

  for (const item of input.items) {
    const createdItem = await tx.itemReceta.create({
      data: {
        tenantId: input.tenantId,
        recetaId: receta.id,
        descripcion: item.descripcion,
        formaFarmaceutica: item.formaFarmaceutica,
        cantidadUnidades: item.cantidadUnidades,
        fraccionDosisPorUnidad: item.fraccionDosisPorUnidad,
        cantidadTotal: item.cantidadTotal,
        unidadTotalId: item.unidadTotalId,
        observaciones: item.observaciones,
        posologia: item.posologia,
        duracionTratamientoDias: item.duracionTratamientoDias,
      },
      select: { id: true },
    });
    await insertComponentes(tx, input.tenantId, createdItem.id, item.componentes);
  }

  return { id: receta.id, numeroInterno: receta.numeroInterno.toString() };
}

export interface RecetaParaAccion {
  id: string;
  pacienteId: string;
  medicoId: string;
  fechaPrescripcion: Date;
  fechaValidaDesde: Date | null;
  origen: OrigenReceta;
  estado: EstadoReceta;
  motivoAnulacion: string | null;
  diagnosticoCodigo: string | null;
  diagnosticoDescripcion: string | null;
  domicilioPaciente: string | null;
  domicilioEntrega: string | null;
}

const SELECT_PARA_ACCION = {
  id: true,
  pacienteId: true,
  medicoId: true,
  fechaPrescripcion: true,
  fechaValidaDesde: true,
  origen: true,
  estado: true,
  motivoAnulacion: true,
  diagnosticoCodigo: true,
  diagnosticoDescripcion: true,
  domicilioPaciente: true,
  domicilioEntrega: true,
} as const;

export async function getRecetaParaAccion(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<RecetaParaAccion | null> {
  return tx.receta.findUnique({ where: { id, tenantId }, select: SELECT_PARA_ACCION }) as Promise<RecetaParaAccion | null>;
}

/** Locks target receta (`SELECT ... FOR UPDATE`) before any caller reads state; returns `false` if missing. */
export async function lockRecetaParaAccion(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.receta WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE
  `;
  return rows.length === 1;
}

/** Mirrors `fsj.receta_assert_editable`: true if any ficha has a non-DESCARTADA preparación. */
export async function existeFichaConPreparacionParaReceta(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ exists: boolean }[]>`
    SELECT EXISTS (
      SELECT 1
      FROM fsj.ficha_tecnica ft
      JOIN fsj.item_receta ir ON ir.tenant_id = ft.tenant_id AND ir.id = ft.item_receta_id
      JOIN fsj.preparacion p ON p.tenant_id = ft.tenant_id AND p.ficha_tecnica_id = ft.id
      WHERE ft.tenant_id = ${tenantId}::uuid AND ir.receta_id = ${recetaId}::uuid AND p.estado <> 'DESCARTADA'
    ) AS exists
  `;
  return rows[0]?.exists ?? false;
}

export interface EditarRecetaHeaderInput {
  id: string;
  pacienteId: string;
  medicoId: string;
  fechaPrescripcion: string;
  fechaValidaDesde: string | null;
  origen: OrigenReceta;
  diagnosticoCodigo: string | null;
  diagnosticoDescripcion: string | null;
  domicilioPaciente: string | null;
  domicilioEntrega: string | null;
}

export interface EditarRecetaHeaderVersion {
  pacienteId: string;
  medicoId: string;
  fechaPrescripcion: string;
  fechaValidaDesde: string | null;
  origen: OrigenReceta;
  diagnosticoCodigo: string | null;
  diagnosticoDescripcion: string | null;
  domicilioPaciente: string | null;
  domicilioEntrega: string | null;
}

export async function updateRecetaHeader(
  tx: Prisma.TransactionClient,
  tenantId: string,
  input: EditarRecetaHeaderInput,
  version: EditarRecetaHeaderVersion,
): Promise<boolean> {
  const result = await tx.receta.updateMany({
    where: {
      id: input.id,
      tenantId,
      pacienteId: version.pacienteId,
      medicoId: version.medicoId,
      fechaPrescripcion: new Date(`${version.fechaPrescripcion}T00:00:00Z`),
      fechaValidaDesde: version.fechaValidaDesde ? new Date(`${version.fechaValidaDesde}T00:00:00Z`) : null,
      origen: version.origen,
      diagnosticoCodigo: version.diagnosticoCodigo,
      diagnosticoDescripcion: version.diagnosticoDescripcion,
      domicilioPaciente: version.domicilioPaciente,
      domicilioEntrega: version.domicilioEntrega,
    },
    data: {
      pacienteId: input.pacienteId,
      medicoId: input.medicoId,
      fechaPrescripcion: new Date(`${input.fechaPrescripcion}T00:00:00Z`),
      fechaValidaDesde: input.fechaValidaDesde ? new Date(`${input.fechaValidaDesde}T00:00:00Z`) : null,
      origen: input.origen,
      diagnosticoCodigo: input.diagnosticoCodigo,
      diagnosticoDescripcion: input.diagnosticoDescripcion,
      domicilioPaciente: input.domicilioPaciente,
      domicilioEntrega: input.domicilioEntrega,
    },
  });
  return result.count === 1;
}

/** Items with a ficha_tecnica or cotización cannot be deleted (insert-only tables with no ON DELETE cascade). */
export async function itemsConFichaOCotizacion(tx: Prisma.TransactionClient, tenantId: string, itemIds: string[]): Promise<Set<string>> {
  if (itemIds.length === 0) return new Set();
  const fichas = await tx.fichaTecnica.findMany({ where: { tenantId, itemRecetaId: { in: itemIds } }, select: { itemRecetaId: true }, distinct: ["itemRecetaId"] });
  const cotizaciones = await tx.cotizacion.findMany({ where: { tenantId, itemRecetaId: { in: itemIds } }, select: { itemRecetaId: true }, distinct: ["itemRecetaId"] });
  return new Set([...fichas, ...cotizaciones].map((r) => r.itemRecetaId));
}

export async function listItemIds(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<string[]> {
  const rows = await tx.itemReceta.findMany({ where: { tenantId, recetaId }, select: { id: true } });
  return rows.map((r) => r.id);
}

export interface ItemDeseado {
  id?: string;
  descripcion: string | null;
  formaFarmaceutica: FormaFarmaceutica;
  cantidadUnidades: number;
  fraccionDosisPorUnidad: string;
  cantidadTotal: string | null;
  unidadTotalId: string | null;
  observaciones: string | null;
  posologia: string | null;
  duracionTratamientoDias: number | null;
  componentes: NuevoComponenteInput[];
}

/**
 * Diffs items by id and replaces each item's componentes wholesale (id instability is safe because nothing
 * references `componente_item_receta.id` while PENDIENTE_PREPARACION). Relies on DB trigger INV-R11.
 */
export async function reemplazarItemsReceta(tx: Prisma.TransactionClient, tenantId: string, recetaId: string, items: ItemDeseado[]): Promise<void> {
  const actuales = await tx.itemReceta.findMany({ where: { tenantId, recetaId }, select: { id: true } });
  const actualesIds = new Set(actuales.map((i) => i.id));
  const enviadosIds = new Set(items.filter((i) => i.id).map((i) => i.id!));

  const aBorrar = [...actualesIds].filter((id) => !enviadosIds.has(id));
  for (const itemId of aBorrar) {
    await tx.componenteItemReceta.deleteMany({ where: { tenantId, itemRecetaId: itemId } });
    await tx.itemReceta.delete({ where: { id: itemId } });
  }

  for (const item of items) {
    let itemId: string;
    if (item.id) {
      await tx.itemReceta.update({
        where: { id: item.id },
        data: {
          descripcion: item.descripcion,
          formaFarmaceutica: item.formaFarmaceutica,
          cantidadUnidades: item.cantidadUnidades,
          fraccionDosisPorUnidad: item.fraccionDosisPorUnidad,
          cantidadTotal: item.cantidadTotal,
          unidadTotalId: item.unidadTotalId,
          observaciones: item.observaciones,
          posologia: item.posologia,
          duracionTratamientoDias: item.duracionTratamientoDias,
        },
      });
      itemId = item.id;
      await tx.componenteItemReceta.deleteMany({ where: { tenantId, itemRecetaId: itemId } });
    } else {
      const created = await tx.itemReceta.create({
        data: {
          tenantId,
          recetaId,
          descripcion: item.descripcion,
          formaFarmaceutica: item.formaFarmaceutica,
          cantidadUnidades: item.cantidadUnidades,
          fraccionDosisPorUnidad: item.fraccionDosisPorUnidad,
          cantidadTotal: item.cantidadTotal,
          unidadTotalId: item.unidadTotalId,
          observaciones: item.observaciones,
          posologia: item.posologia,
          duracionTratamientoDias: item.duracionTratamientoDias,
        },
        select: { id: true },
      });
      itemId = created.id;
    }
    await insertComponentes(tx, tenantId, itemId, item.componentes);
  }
}

export async function itemsConPreparacionIniciada(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<string[]> {
  const rows = await tx.$queryRaw<{ item_receta_id: string }[]>`
    SELECT DISTINCT p.item_receta_id
    FROM fsj.preparacion p
    JOIN fsj.item_receta ir ON ir.tenant_id = p.tenant_id AND ir.id = p.item_receta_id
    WHERE p.tenant_id = ${tenantId}::uuid AND ir.receta_id = ${recetaId}::uuid AND p.estado = 'INICIADA'
  `;
  return rows.map((r) => r.item_receta_id);
}

export async function anularReceta(tx: Prisma.TransactionClient, tenantId: string, id: string, motivo: string): Promise<void> {
  await tx.receta.update({ where: { id, tenantId }, data: { estado: "ANULADA", motivoAnulacion: motivo } });
}

export interface PagoDeReceta {
  id: string;
  estado: EstadoReceta;
  pagada: boolean;
  pagadaEn: Date | null;
  pagadaPorId: string | null;
}

/** Call after `lockRecetaParaAccion`. */
export async function getPagoDeReceta(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<PagoDeReceta | null> {
  return tx.receta.findUnique({ where: { id, tenantId }, select: { id: true, estado: true, pagada: true, pagadaEn: true, pagadaPorId: true } });
}

/** Updates all three payment columns together to satisfy DB constraint `receta_pagada_check`. */
export async function setPagoDeReceta(tx: Prisma.TransactionClient, tenantId: string, id: string, pagada: boolean, usuarioId: string): Promise<void> {
  await tx.receta.update({
    where: { id, tenantId },
    data: pagada ? { pagada: true, pagadaEn: new Date(), pagadaPorId: usuarioId } : { pagada: false, pagadaEn: null, pagadaPorId: null },
  });
}
