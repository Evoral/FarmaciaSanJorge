/**
 * Reads `fsj.partida` directly via plain `SELECT` (no `FOR UPDATE`, INV-R02) instead of importing
 * `modules/stock` infrastructure, keeping module boundaries isolated.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { EstadoReceta } from "@/generated/prisma/enums";
import type { UnidadDeConversion } from "@/shared/decimal/convertir-unidad";
import type { PartidaCosteo } from "../domain/calcular-cotizacion";

export async function jornadaActualTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const rows = await tx.$queryRaw<{ jornada: string }[]>`
    SELECT fsj.jornada_actual(${tenantId}::uuid)::text AS jornada
  `;
  if (!rows[0]) throw new Error(`jornadaActualTenant: no row for tenant ${tenantId}`);
  return rows[0].jornada;
}

export interface ItemParaCotizar {
  id: string;
  recetaId: string;
  recetaEstado: EstadoReceta;
  descripcion: string | null;
  formaFarmaceutica: string;
}

export async function getItemParaCotizar(tx: Prisma.TransactionClient, tenantId: string, itemRecetaId: string): Promise<ItemParaCotizar | null> {
  const row = await tx.itemReceta.findUnique({
    where: { id: itemRecetaId, tenantId },
    select: {
      id: true,
      recetaId: true,
      descripcion: true,
      formaFarmaceutica: true,
      receta: { select: { estado: true } },
    },
  });
  if (!row) return null;
  return {
    id: row.id,
    recetaId: row.recetaId,
    recetaEstado: row.receta.estado,
    descripcion: row.descripcion,
    formaFarmaceutica: row.formaFarmaceutica,
  };
}

export interface LineaParaCostear {
  drogaId: string;
  drogaNombre: string;
  unidadSimbolo: string;
  unidad: UnidadDeConversion;
  cantidadAPesar: string | null;
  esEnraseManual: boolean;
  orden: number;
}

export interface UltimaFicha {
  fichaTecnicaId: string;
  version: number;
  lineas: LineaParaCostear[];
}

/** Highest `version` ficha_tecnica for the item (cotizar always uses the latest). */
export async function getUltimaFichaConLineas(tx: Prisma.TransactionClient, tenantId: string, itemRecetaId: string): Promise<UltimaFicha | null> {
  const ficha = await tx.fichaTecnica.findFirst({
    where: { tenantId, itemRecetaId },
    orderBy: { version: "desc" },
    select: {
      id: true,
      version: true,
      lineas: {
        orderBy: { orden: "asc" },
        select: {
          drogaId: true,
          drogaNombre: true,
          cantidadAPesar: true,
          esEnraseManual: true,
          orden: true,
          unidadMedida: { select: { simbolo: true, factorABase: true, tipoMagnitud: true } },
        },
      },
    },
  });
  if (!ficha) return null;

  return {
    fichaTecnicaId: ficha.id,
    version: ficha.version,
    lineas: ficha.lineas.map((l) => ({
      drogaId: l.drogaId,
      drogaNombre: l.drogaNombre,
      unidadSimbolo: l.unidadMedida.simbolo,
      unidad: { factorABase: l.unidadMedida.factorABase.toString(), tipoMagnitud: l.unidadMedida.tipoMagnitud },
      cantidadAPesar: l.cantidadAPesar ? l.cantidadAPesar.toString() : null,
      esEnraseManual: l.esEnraseManual,
      orden: l.orden,
    })),
  };
}

/** Plain `SELECT` (never `FOR UPDATE`, INV-R02). Expiry is not filtered here because `calcularCotizacion` checks `jornadaActual`. */
export async function getPartidasElegiblesDeDroga(tx: Prisma.TransactionClient, tenantId: string, drogaId: string): Promise<PartidaCosteo[]> {
  const rows = await tx.partida.findMany({
    where: { tenantId, drogaId, cantidadDisponible: { gt: 0 } },
    select: { id: true, cantidadDisponible: true, fechaVencimientoVigente: true, fechaApertura: true, costoUnitario: true, actividadDeclarada: true, potenciaDeclarada: true },
  });
  return rows.map((p) => ({
    id: p.id,
    cantidadDisponible: p.cantidadDisponible.toString(),
    // `fechaVencimientoVigente` reflects the latest reanálisis or original expiry (INV-S10).
    fechaVencimiento: p.fechaVencimientoVigente?.toISOString().slice(0, 10) ?? null,
    fechaApertura: p.fechaApertura ? p.fechaApertura.toISOString() : null,
    costoUnitario: p.costoUnitario.toString(),
    actividadDeclarada: p.actividadDeclarada ? p.actividadDeclarada.toString() : null,
    potenciaDeclarada: p.potenciaDeclarada ? p.potenciaDeclarada.toString() : null,
  }));
}

export async function getUnidadesBaseDeDrogas(tx: Prisma.TransactionClient, tenantId: string, drogaIds: readonly string[]): Promise<Map<string, UnidadDeConversion>> {
  if (drogaIds.length === 0) return new Map();
  const rows = await tx.droga.findMany({
    where: { tenantId, id: { in: [...drogaIds] } },
    select: { id: true, unidadBase: { select: { factorABase: true, tipoMagnitud: true } } },
  });
  return new Map(rows.map((d) => [d.id, { factorABase: d.unidadBase.factorABase.toString(), tipoMagnitud: d.unidadBase.tipoMagnitud }]));
}

export interface NuevaCotizacionInput {
  tenantId: string;
  itemRecetaId: string;
  costoInsumos: string;
  /** R7a: pricing base with IVA. */
  costoInsumosConIva: string;
  margenAplicado: string;
  precioMinimoAplicado: boolean;
  precioFinal: string;
  reglaPrecioId: string;
  esParcial: boolean;
  esIncompleta: boolean;
  detalle: Prisma.InputJsonValue;
  calculadaPorId: string;
}

export async function insertCotizacion(tx: Prisma.TransactionClient, input: NuevaCotizacionInput): Promise<{ id: string; calculadaEn: Date }> {
  const row = await tx.cotizacion.create({
    data: {
      tenantId: input.tenantId,
      itemRecetaId: input.itemRecetaId,
      costoInsumos: input.costoInsumos,
      costoInsumosConIva: input.costoInsumosConIva,
      margenAplicado: input.margenAplicado,
      precioMinimoAplicado: input.precioMinimoAplicado,
      precioFinal: input.precioFinal,
      reglaPrecioId: input.reglaPrecioId,
      esParcial: input.esParcial,
      esIncompleta: input.esIncompleta,
      detalle: input.detalle,
      calculadaPorId: input.calculadaPorId,
    },
    select: { id: true, calculadaEn: true },
  });
  return row;
}

export interface CotizacionItem {
  id: string;
  costoInsumos: string;
  /** `null` in legacy snapshots priced without IVA. */
  costoInsumosConIva: string | null;
  margenAplicado: string;
  precioMinimoAplicado: boolean;
  precioFinal: string;
  esParcial: boolean;
  esIncompleta: boolean;
  detalle: unknown;
  calculadaEn: Date;
  calculadaPorNombre: string;
  calculadaPorApellido: string;
}

const COTIZACION_SELECT = {
  id: true,
  costoInsumos: true,
  costoInsumosConIva: true,
  margenAplicado: true,
  precioMinimoAplicado: true,
  precioFinal: true,
  esParcial: true,
  esIncompleta: true,
  detalle: true,
  calculadaEn: true,
  calculadaPor: { select: { nombre: true, apellido: true } },
} as const;

function mapCotizacion(row: {
  id: string;
  costoInsumos: Prisma.Decimal;
  costoInsumosConIva: Prisma.Decimal | null;
  margenAplicado: Prisma.Decimal;
  precioMinimoAplicado: boolean;
  precioFinal: Prisma.Decimal;
  esParcial: boolean;
  esIncompleta: boolean;
  detalle: unknown;
  calculadaEn: Date;
  calculadaPor: { nombre: string; apellido: string };
}): CotizacionItem {
  return {
    id: row.id,
    costoInsumos: row.costoInsumos.toString(),
    costoInsumosConIva: row.costoInsumosConIva?.toString() ?? null,
    margenAplicado: row.margenAplicado.toString(),
    precioMinimoAplicado: row.precioMinimoAplicado,
    precioFinal: row.precioFinal.toString(),
    esParcial: row.esParcial,
    esIncompleta: row.esIncompleta,
    detalle: row.detalle,
    calculadaEn: row.calculadaEn,
    calculadaPorNombre: row.calculadaPor.nombre,
    calculadaPorApellido: row.calculadaPor.apellido,
  };
}

/** INV-R06: vigente = highest `calculadaEn`. */
export async function getCotizacionVigente(tx: Prisma.TransactionClient, tenantId: string, itemRecetaId: string): Promise<CotizacionItem | null> {
  const row = await tx.cotizacion.findFirst({
    where: { tenantId, itemRecetaId },
    orderBy: { calculadaEn: "desc" },
    select: COTIZACION_SELECT,
  });
  return row ? mapCotizacion(row) : null;
}

export async function listHistorialCotizaciones(tx: Prisma.TransactionClient, tenantId: string, itemRecetaId: string): Promise<CotizacionItem[]> {
  const rows = await tx.cotizacion.findMany({
    where: { tenantId, itemRecetaId },
    orderBy: { calculadaEn: "desc" },
    select: COTIZACION_SELECT,
  });
  return rows.map(mapCotizacion);
}
