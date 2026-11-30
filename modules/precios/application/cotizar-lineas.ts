/**
 * Shared costing entry point (plain reads, no `FOR UPDATE` -- INV-R02) for `cotizaciones.calcular` and
 * `recetas.presupuestar` (openspec/specs/presupuesto-receta/spec.md). Uses supplier/formula costs
 * (openspec/specs/costos-proveedor/spec.md, R25-R27, R38); callers supply their own tx and `regla`.
 */
import type { Prisma } from "@/generated/prisma/client";
import { DomainError } from "@/shared/errors";
import { calcularCostosAcumulados, calcularCotizacion, calcularCotizacionesAcumuladas, mensajeSinCostoProveedor } from "../domain/calcular-cotizacion";
import type { CostoCalculado, CotizacionCalculada, LineaCosteoInput, PartidaCosteo } from "../domain/calcular-cotizacion";
import { costosParaCotizar, type CostosParaCotizar } from "@/modules/costos-proveedor/application/costos-proveedor-para-cotizar";
import type { ReglasPrecio } from "../domain/regla-precio";
import { getPartidasElegiblesDeDroga, getUnidadesBaseDeDrogas, jornadaActualTenant } from "../infrastructure/cotizacion-repository";
import { getReglaVigente } from "../infrastructure/regla-precio-repository";
import type { ReglaVigente } from "../infrastructure/regla-precio-repository";

export type { ReglaVigente };

export async function cargarReglaPrecioVigente(tx: Prisma.TransactionClient, tenantId: string): Promise<ReglaVigente | null> {
  return getReglaVigente(tx, tenantId);
}

export type CodigoCotizacionNoCalculable = "SIN_REGLA_PRECIO" | "SIN_FICHA" | "SIN_COSTO_PROVEEDOR";

export class CotizacionNoCalculableError extends DomainError {
  readonly codigo: CodigoCotizacionNoCalculable;

  constructor(codigo: CodigoCotizacionNoCalculable, message: string) {
    super(message);
    this.codigo = codigo;
  }
}

export type LineaACostear = Omit<LineaCosteoInput, "unidadStock">;

/** Falls back to the línea's own unit if the droga is not found (it has no partidas either). */
async function conUnidadStock(
  tx: Prisma.TransactionClient,
  tenantId: string,
  lineas: readonly LineaACostear[],
  costos: CostosParaCotizar,
): Promise<LineaCosteoInput[]> {
  const unidades = await getUnidadesBaseDeDrogas(tx, tenantId, [...new Set(lineas.map((l) => l.drogaId))]);
  return lineas.map((l) => ({
    ...l,
    unidadStock: unidades.get(l.drogaId) ?? l.unidad,
    costoProveedor: costos.proveedor.get(l.drogaId) ?? null,
    costoFormula: costos.formula.get(l.drogaId) ?? null,
    componentesSinCosto: costos.componentesSinCosto.get(l.drogaId),
  }));
}

export async function cotizarLineas(
  tx: Prisma.TransactionClient,
  tenantId: string,
  lineas: readonly LineaACostear[],
  reglas: ReglasPrecio,
): Promise<CotizacionCalculada> {
  const jornadaActual = await jornadaActualTenant(tx, tenantId);
  const partidas = new Map<string, PartidaCosteo[]>();
  const drogaIds = [...new Set(lineas.filter((l) => !l.esEnraseManual).map((l) => l.drogaId))];
  for (const drogaId of drogaIds) partidas.set(drogaId, await getPartidasElegiblesDeDroga(tx, tenantId, drogaId));
  const costos = await costosParaCotizar(tx, tenantId, drogaIds);
  const cotizacion = calcularCotizacion(await conUnidadStock(tx, tenantId, lineas, costos), (drogaId) => partidas.get(drogaId) ?? [], jornadaActual, reglas);
  if (cotizacion.drogasSinPrecio.length > 0) {
    throw new CotizacionNoCalculableError("SIN_COSTO_PROVEEDOR", mensajeSinCostoProveedor(cotizacion.drogasSinPrecio));
  }
  return cotizacion;
}

async function cargarInsumosParaCosteo(
  tx: Prisma.TransactionClient,
  tenantId: string,
  items: readonly (readonly LineaACostear[])[],
): Promise<{
  jornadaActual: string;
  partidas: Map<string, PartidaCosteo[]>;
  itemsConUnidad: LineaCosteoInput[][];
}> {
  const jornadaActual = await jornadaActualTenant(tx, tenantId);
  const partidas = new Map<string, PartidaCosteo[]>();
  const drogaIds = [...new Set(items.flatMap((lineas) => lineas.filter((l) => !l.esEnraseManual).map((l) => l.drogaId)))];
  for (const drogaId of drogaIds) partidas.set(drogaId, await getPartidasElegiblesDeDroga(tx, tenantId, drogaId));
  const costos = await costosParaCotizar(tx, tenantId, drogaIds);
  const itemsConUnidad: LineaCosteoInput[][] = [];
  for (const lineas of items) itemsConUnidad.push(await conUnidadStock(tx, tenantId, lineas, costos));
  return { jornadaActual, partidas, itemsConUnidad };
}

export async function costearItemsAcumulado(
  tx: Prisma.TransactionClient,
  tenantId: string,
  items: readonly (readonly LineaACostear[])[],
): Promise<CostoCalculado[]> {
  const { jornadaActual, partidas, itemsConUnidad } = await cargarInsumosParaCosteo(tx, tenantId, items);
  return calcularCostosAcumulados(itemsConUnidad, (drogaId) => partidas.get(drogaId) ?? [], jornadaActual);
}

/**
 * Costs a receta's items sequentially against shared stock so two items don't both look covered,
 * while pricing each item independently. Items with missing supplier costs return `drogasSinPrecio` (R27).
 */
export async function cotizarItemsAcumulado(
  tx: Prisma.TransactionClient,
  tenantId: string,
  items: readonly (readonly LineaACostear[])[],
  reglas: ReglasPrecio,
): Promise<CotizacionCalculada[]> {
  const { jornadaActual, partidas, itemsConUnidad } = await cargarInsumosParaCosteo(tx, tenantId, items);
  return calcularCotizacionesAcumuladas(itemsConUnidad, (drogaId) => partidas.get(drogaId) ?? [], jornadaActual, reglas);
}
