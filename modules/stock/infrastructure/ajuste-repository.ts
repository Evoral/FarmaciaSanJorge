import { Prisma } from "@/generated/prisma/client";
import type { TipoMovimiento, MotivoAjuste as PrismaMotivoAjuste } from "@/generated/prisma/enums";

// AJUSTE always subtracts; `autorizadoPorId` must come from `verificarCoFirmaDt`, never raw client input.

export interface NuevoAjusteInput {
  tenantId: string;
  partidaId: string;
  cantidad: string;
  motivoAjuste: PrismaMotivoAjuste;
  observacion: string;
  registradoPorId: string;
  autorizadoPorId: string;
  /** A pérdida registered during a preparación (openspec/specs/reserva-stock-preparacion/spec.md): `movimiento_stock.preparacion_id`. */
  preparacionId?: string | null;
}

export interface NuevaCorreccionInicialSumaInput {
  tenantId: string;
  partidaId: string;
  cantidad: string;
  observacion?: string;
  registradoPorId: string;
}

export async function insertCorreccionInicialSuma(
  tx: Prisma.TransactionClient,
  input: NuevaCorreccionInicialSumaInput,
): Promise<{ id: string }> {
  return tx.movimientoStock.create({
    data: {
      tenantId: input.tenantId,
      partidaId: input.partidaId,
      tipo: "CORRECCION_INICIAL_SUMA" as TipoMovimiento,
      cantidad: input.cantidad,
      observacion: input.observacion ?? "Frasco adicional del relevamiento",
      registradoPorId: input.registradoPorId,
    },
    select: { id: true },
  });
}

export interface NuevaCorreccionInicialRestaInput {
  tenantId: string;
  partidaId: string;
  cantidad: string;
  observacion?: string | null;
  registradoPorId: string;
  autorizadoPorId?: string | null;
}

export async function insertCorreccionInicialResta(
  tx: Prisma.TransactionClient,
  input: NuevaCorreccionInicialRestaInput,
): Promise<{ id: string }> {
  return tx.movimientoStock.create({
    data: {
      tenantId: input.tenantId,
      partidaId: input.partidaId,
      tipo: "CORRECCION_INICIAL_RESTA" as TipoMovimiento,
      cantidad: input.cantidad,
      observacion: input.observacion ?? null,
      registradoPorId: input.registradoPorId,
      autorizadoPorId: input.autorizadoPorId ?? null,
    },
    select: { id: true },
  });
}

export async function insertAjuste(tx: Prisma.TransactionClient, input: NuevoAjusteInput): Promise<{ id: string }> {
  return tx.movimientoStock.create({
    data: {
      tenantId: input.tenantId,
      partidaId: input.partidaId,
      tipo: "AJUSTE" as TipoMovimiento,
      cantidad: input.cantidad,
      motivoAjuste: input.motivoAjuste,
      observacion: input.observacion,
      registradoPorId: input.registradoPorId,
      autorizadoPorId: input.autorizadoPorId,
      preparacionId: input.preparacionId ?? null,
    },
    select: { id: true },
  });
}
