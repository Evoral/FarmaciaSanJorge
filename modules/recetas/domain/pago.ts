/**
 * Payment flag rules (openspec/specs/pago-receta/spec.md), orthogonal to `EstadoReceta`:
 * ANULADA recetas cannot change payment (DB backstop INV-R13), and ENTREGADA recetas cannot be unmarked
 * (DB backstop INV-R14), though marking an unpaid ENTREGADA receta as paid is valid.
 */
import { DomainError } from "@/shared/errors";
import type { EstadoReceta } from "./receta";

export const MENSAJE_PAGO_RECETA_ANULADA = "La receta está anulada: no se puede modificar su pago.";

export const FILTROS_PAGO_RECETA = ["pagadas", "impagas"] as const;
export type FiltroPagoReceta = (typeof FILTROS_PAGO_RECETA)[number];

export const FILTRO_PAGO_RECETA_LABELS: Readonly<Record<FiltroPagoReceta, string>> = {
  pagadas: "Pagadas",
  impagas: "Impagas",
};

export function parseFiltroPagoReceta(valor: string | undefined | null): FiltroPagoReceta | undefined {
  return (FILTROS_PAGO_RECETA as readonly string[]).includes(valor ?? "") ? (valor as FiltroPagoReceta) : undefined;
}

export function etiquetaPago(pagada: boolean): string {
  return pagada ? "Pagada" : "Impaga";
}

export function puedeCambiarPago(estado: EstadoReceta): boolean {
  return estado !== "ANULADA";
}

export function validarPagoModificable(estado: EstadoReceta): void {
  if (!puedeCambiarPago(estado)) throw new DomainError(MENSAJE_PAGO_RECETA_ANULADA);
}

export const MENSAJE_PAGO_RECETA_ENTREGADA = "La receta ya fue entregada: no se puede marcar como impaga.";

export function puedeDesmarcarPago(estado: EstadoReceta): boolean {
  return estado !== "ENTREGADA";
}

export type CambioPago = "marcar" | "desmarcar" | "sin-cambio";

/** Idempotent no-op when already in desired state so `pagadaEn`/`pagadaPorId` preserve the first marking. */
export function decidirCambioPago(actual: boolean, deseada: boolean): CambioPago {
  if (actual === deseada) return "sin-cambio";
  return deseada ? "marcar" : "desmarcar";
}
