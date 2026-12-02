import { Prisma } from "@/generated/prisma/client";
import type { TipoMovimiento } from "@/generated/prisma/enums";
import { DomainError } from "@/shared/errors";

// Partida INSERT + mandatory INGRESO movement in the same tx (deferred constraint trigger requires atomicity at commit).

export interface NuevaPartidaInput {
  /** Default COMPRA (INGRESO_COMPRA); EXISTENCIA_INICIAL writes INGRESO_INICIAL. */
  origen?: "COMPRA" | "EXISTENCIA_INICIAL";
  tenantId: string;
  drogaId: string;
  proveedorId: string | null;
  lote: string;
  costoUnitario: string;
  /** Already converted to the droga's unidad base. */
  cantidadInicialBase: string;
  /** YYYY-MM-DD; `null` = does not expire (insumo only). */
  fechaVencimiento: string | null;
  registradoPorId: string;
  numeroValeAdquisicion: string | null;
  /** The lot's purity (%), `null` = 100%. */
  potenciaDeclarada: string | null;
  /** The lot's declared activity (U.I./g), exclusive with `potenciaDeclarada`. */
  actividadDeclarada?: string | null;
  /** Set only by the invoice import (`null` for a manual alta). */
  comprobanteCompraId?: string | null;
  despachoImportacion?: string | null;
  paisOrigen?: string | null;
}

/**
 * Pre-check for `uq (tenant, droga, proveedor, lote)` and `uq_partida_lote_sin_proveedor` (when `proveedorId` is null)
 * so the error targets the `lote` field instead of raising a generic unique violation.
 */
export async function existePartidaLote(tx: Prisma.TransactionClient, tenantId: string, drogaId: string, proveedorId: string | null, lote: string): Promise<boolean> {
  const row = await tx.partida.findFirst({ where: { tenantId, drogaId, proveedorId, lote }, select: { id: true } });
  return row !== null;
}

export interface ProveedorParaIngreso {
  id: string;
  razonSocial: string;
  fechaBaja: Date | null;
}

export async function getProveedorParaIngreso(tx: Prisma.TransactionClient, tenantId: string, proveedorId: string): Promise<ProveedorParaIngreso | null> {
  return tx.proveedor.findUnique({ where: { id: proveedorId, tenantId }, select: { id: true, razonSocial: true, fechaBaja: true } });
}

/** Readable unidad name for audit rows (global catalog). `null` if it does not exist. */
export async function getEtiquetaUnidad(tx: Prisma.TransactionClient, unidadId: string): Promise<string | null> {
  const unidad = await tx.unidadMedida.findUnique({ where: { id: unidadId }, select: { nombre: true, simbolo: true } });
  return unidad ? `${unidad.nombre} (${unidad.simbolo})` : null;
}

function textoErrorDb(e: unknown): string {
  if (!(e instanceof Error)) return "";
  const metaCause = (e as { meta?: { driverAdapterError?: { cause?: { message?: string } } } }).meta?.driverAdapterError?.cause?.message;
  return [e.message, metaCause].filter(Boolean).join(" ");
}

/**
 * Maps DB CHECKs (`partida_potencia_o_actividad_check`, `partida_actividad_declarada_check`,
 * `relevamiento_fila_*`) and `trg_partida_validar_actividad` refusals to a `DomainError`
 * with Spanish copy and the offending field(s). Rethrows anything else.
 */
export function mapPartidaActividadDbError(
  e: unknown,
  fields: { actividad?: string; potencia?: string } = {},
): never {
  const actividadField = fields.actividad ?? "actividadDeclarada";
  const potenciaField = fields.potencia ?? "potenciaDeclarada";
  const msg = textoErrorDb(e);

  if (msg.includes("partida_potencia_o_actividad_check") || msg.includes("relevamiento_fila_potencia_o_actividad_check")) {
    throw new DomainError("Una partida no puede tener pureza (%) y actividad (U.I./g) al mismo tiempo.", {
      fields: [actividadField, potenciaField],
    });
  }
  if (msg.includes("partida_actividad_declarada_check") || msg.includes("relevamiento_fila_actividad_declarada_check")) {
    throw new DomainError("La actividad (U.I./g) debe ser mayor que cero.", {
      fields: [actividadField],
    });
  }
  if (msg.includes("cannot set actividad_declarada because droga")) {
    throw new DomainError("Esta droga no se dosifica en U.I.", {
      fields: [actividadField],
    });
  }
  if (msg.includes("cannot switch between gram lot and U.I. lot after intake")) {
    throw new DomainError("No se puede cambiar el tipo de partida (gramos vs. U.I.) después del ingreso.", {
      fields: [actividadField],
    });
  }
  throw e;
}

export async function insertPartidaConIngreso(tx: Prisma.TransactionClient, input: NuevaPartidaInput): Promise<{ id: string; movimientoId: string }> {
  let partida: { id: string };
  try {
    partida = await tx.partida.create({
      data: {
        tenantId: input.tenantId,
        drogaId: input.drogaId,
        proveedorId: input.proveedorId,
        lote: input.lote,
        costoUnitario: input.costoUnitario,
        cantidadInicial: input.cantidadInicialBase,
        fechaVencimiento: input.fechaVencimiento ? new Date(`${input.fechaVencimiento}T00:00:00Z`) : null,
        potenciaDeclarada: input.potenciaDeclarada,
        actividadDeclarada: input.actividadDeclarada ?? null,
        comprobanteCompraId: input.comprobanteCompraId ?? null,
        despachoImportacion: input.despachoImportacion ?? null,
        paisOrigen: input.paisOrigen ?? null,
        origen: input.origen ?? "COMPRA",
      },
      select: { id: true },
    });
  } catch (e) {
    mapPartidaActividadDbError(e);
  }

  const movimiento = await tx.movimientoStock.create({
    data: {
      tenantId: input.tenantId,
      partidaId: partida.id,
      tipo: (input.origen === "EXISTENCIA_INICIAL" ? "INGRESO_INICIAL" : "INGRESO_COMPRA") as TipoMovimiento,
      cantidad: input.cantidadInicialBase,
      registradoPorId: input.registradoPorId,
      numeroValeAdquisicion: input.numeroValeAdquisicion ?? undefined,
    },
    select: { id: true },
  });

  return { id: partida.id, movimientoId: movimiento.id };
}

const PLACEHOLDER_UUID = "00000000-0000-0000-0000-000000000000";
const PLACEHOLDER_DATE = new Date(0);

export interface NuevoAsientoContralorStockInput {
  tenantId: string;
  tipo: "INGRESO" | "AJUSTE";
  drogaId: string;
  drogaDescripcion: string;
  /** In the droga's unidad base, like the movimiento. */
  cantidad: string;
  unidadMedidaId: string;
  movimientoStockId: string;
  /** INGRESO only (asiento_contralor_tipo_check). */
  numeroValeAdquisicion: string | null;
  registradoPorId: string;
}

/**
 * INSERT `asiento_contralor` for a compra (INGRESO) or an ajuste (AJUSTE) of a controlled droga -- INV-L08, same
 * transaction as the movimiento. `fsj.asiento_contralor_preparar` assigns libro, número, fecha, saldos and hash: the
 * placeholders below are overwritten (same pattern as the preparación's EGRESO).
 */
export async function insertAsientoContralorStock(tx: Prisma.TransactionClient, input: NuevoAsientoContralorStockInput): Promise<{ id: string }> {
  return tx.asientoContralor.create({
    data: {
      tenantId: input.tenantId,
      libroId: PLACEHOLDER_UUID,
      numeroCorrelativo: BigInt(0),
      fechaAsiento: PLACEHOLDER_DATE,
      tipoMovimiento: input.tipo,
      drogaId: input.drogaId,
      drogaDescripcion: input.drogaDescripcion,
      cantidad: input.cantidad,
      unidadMedidaId: input.unidadMedidaId,
      saldoAnterior: "0",
      saldoPosterior: "0",
      movimientoStockId: input.movimientoStockId,
      numeroValeAdquisicion: input.numeroValeAdquisicion,
      hashIntegridad: "",
      hashAnterior: "",
      registradoPorId: input.registradoPorId,
    },
    select: { id: true },
  });
}
