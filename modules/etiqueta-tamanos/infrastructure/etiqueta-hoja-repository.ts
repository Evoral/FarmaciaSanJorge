/**
 * Measures are `numeric(4,1)` converted between Prisma `Decimal` and plain numbers;
 * a missing row falls back to A4 / 5 mm default until the first edit inserts it.
 */
import type { Prisma } from "@/generated/prisma/client";
import { HOJA_PREDETERMINADA } from "../domain/etiqueta-hoja";
import type { HojaEtiqueta } from "../domain/etiqueta-hoja";
import { FONDO_ETIQUETA_PREDETERMINADO, TONO_FONDO_ROJO_PREDETERMINADO, esTonoFondoRojoValido } from "../domain/etiqueta-fondo";
import type { FondoEtiquetaConfig } from "../domain/etiqueta-fondo";

export async function getEtiquetaHoja(tx: Prisma.TransactionClient, tenantId: string): Promise<HojaEtiqueta> {
  const row = await tx.etiquetaHoja.findFirst({ where: { tenantId }, select: { anchoMm: true, altoMm: true, margenMm: true } });
  return row ? { anchoMm: row.anchoMm.toNumber(), altoMm: row.altoMm.toNumber(), margenMm: row.margenMm.toNumber() } : { ...HOJA_PREDETERMINADA };
}

/** Acquires `FOR UPDATE` before sheet edit reads active sizes so concurrent size creation cannot slip past fit check. */
export async function lockEtiquetaHoja(tx: Prisma.TransactionClient, tenantId: string): Promise<void> {
  await tx.$queryRaw`SELECT tenant_id FROM fsj.etiqueta_hoja WHERE tenant_id = ${tenantId}::uuid FOR UPDATE`;
}

/** Acquires `FOR SHARE` during size commands so no sheet edit can commit concurrently. */
export async function lockEtiquetaHojaCompartida(tx: Prisma.TransactionClient, tenantId: string): Promise<void> {
  await tx.$queryRaw`SELECT tenant_id FROM fsj.etiqueta_hoja WHERE tenant_id = ${tenantId}::uuid FOR SHARE`;
}

export async function upsertEtiquetaHoja(tx: Prisma.TransactionClient, tenantId: string, hoja: HojaEtiqueta): Promise<void> {
  const datos = { anchoMm: hoja.anchoMm.toFixed(1), altoMm: hoja.altoMm.toFixed(1), margenMm: hoja.margenMm.toFixed(1) };
  const { count } = await tx.etiquetaHoja.updateMany({ where: { tenantId }, data: { ...datos, updatedAt: new Date() } });
  if (count === 0) await tx.etiquetaHoja.create({ data: { tenantId, ...datos } });
}

export async function getIncluirExcipientes(tx: Prisma.TransactionClient, tenantId: string): Promise<boolean> {
  const row = await tx.etiquetaHoja.findFirst({ where: { tenantId }, select: { incluirExcipientes: true } });
  return row?.incluirExcipientes ?? false;
}

/** Inserts default sheet row if missing. */
export async function upsertIncluirExcipientes(tx: Prisma.TransactionClient, tenantId: string, incluirExcipientes: boolean): Promise<void> {
  const { count } = await tx.etiquetaHoja.updateMany({ where: { tenantId }, data: { incluirExcipientes, updatedAt: new Date() } });
  if (count > 0) return;
  const hoja = HOJA_PREDETERMINADA;
  await tx.etiquetaHoja.create({ data: { tenantId, anchoMm: hoja.anchoMm.toFixed(1), altoMm: hoja.altoMm.toFixed(1), margenMm: hoja.margenMm.toFixed(1), incluirExcipientes } });
}

export async function getFondoEtiqueta(tx: Prisma.TransactionClient, tenantId: string): Promise<FondoEtiquetaConfig> {
  const row = await tx.etiquetaHoja.findFirst({
    where: { tenantId },
    select: { formasFondoRojo: true, tonoFondoRojo: true },
  });
  if (!row) return { ...FONDO_ETIQUETA_PREDETERMINADO };
  const tono = esTonoFondoRojoValido(row.tonoFondoRojo) ? row.tonoFondoRojo : TONO_FONDO_ROJO_PREDETERMINADO;
  return {
    formasFondoRojo: row.formasFondoRojo,
    tonoFondoRojo: tono,
  };
}

/** Inserts default sheet row if missing. */
export async function upsertFondoEtiqueta(
  tx: Prisma.TransactionClient,
  tenantId: string,
  config: FondoEtiquetaConfig,
): Promise<void> {
  const { count } = await tx.etiquetaHoja.updateMany({
    where: { tenantId },
    data: { formasFondoRojo: config.formasFondoRojo, tonoFondoRojo: config.tonoFondoRojo, updatedAt: new Date() },
  });
  if (count > 0) return;
  const hoja = HOJA_PREDETERMINADA;
  await tx.etiquetaHoja.create({
    data: {
      tenantId,
      anchoMm: hoja.anchoMm.toFixed(1),
      altoMm: hoja.altoMm.toFixed(1),
      margenMm: hoja.margenMm.toFixed(1),
      formasFondoRojo: config.formasFondoRojo,
      tonoFondoRojo: config.tonoFondoRojo,
    },
  });
}
