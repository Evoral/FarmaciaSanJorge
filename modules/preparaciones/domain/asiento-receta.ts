/**
 * Pure rules for the single libro recetario asiento per receta (openspec/specs/libro-recetario-y-contralor/spec.md).
 */
import { DomainError } from "@/shared/errors";

export interface DetalleDeItem {
  lineaPesajeId: string;
  descripcion: string;
  cantidad: string;
  unidadTexto: string;
  orden: number;
}

export interface ItemDelAsiento {
  numero: number;
  preparacionId: string;
  formulaTexto: string;
  detalles: readonly DetalleDeItem[];
}

function enOrdenDeItem<T extends { numero: number }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.numero - b.numero);
}

/** Joins each ítem's fórmula (drogas only, without "Ítem N" labels) in ítem order. */
export function formatearFormulaReceta(items: readonly Pick<ItemDelAsiento, "numero" | "formulaTexto">[]): string {
  return enOrdenDeItem(items)
    .map((item) => item.formulaTexto)
    .join(" | ");
}

export function ensamblarDetallesReceta(items: readonly Pick<ItemDelAsiento, "numero" | "detalles">[]): DetalleDeItem[] {
  return enOrdenDeItem(items)
    .flatMap((item) => [...item.detalles].sort((a, b) => a.orden - b.orden))
    .map((detalle, indice) => ({ ...detalle, orden: indice + 1 }));
}

export function preparacionesDelAsiento(items: readonly Pick<ItemDelAsiento, "numero" | "preparacionId">[]): { preparacionId: string; orden: number }[] {
  return enOrdenDeItem(items).map((item, indice) => ({ preparacionId: item.preparacionId, orden: indice + 1 }));
}

export const MENSAJE_RECETA_CON_VARIOS_ITEMS = "Esta receta tiene varios ítems: se registran juntos en el libro desde la toma (Imprimir etiquetas).";

export interface ItemDeRecetaParaConfirmar {
  itemRecetaId: string;
  estadoPreparacion: "INICIADA" | "CONFIRMADA" | null;
}

/**
 * Refuses single-preparación confirmation while another ítem of the receta is not CONFIRMADA
 * (would require a second asiento for the same receta, INV-L24).
 */
export function validarConfirmacionIndividual(items: readonly ItemDeRecetaParaConfirmar[], itemRecetaId: string): void {
  if (items.some((item) => item.itemRecetaId !== itemRecetaId && item.estadoPreparacion !== "CONFIRMADA")) {
    throw new DomainError(MENSAJE_RECETA_CON_VARIOS_ITEMS);
  }
}

/** A preparación's SISTEMA asiento is either its legacy per-ítem one or the por-receta one, never both (INV-P04). */
export function asientoSistemaDe<A>(prep: { asientosRecetario: readonly A[]; asientoPreparacion: { asiento: A } | null }): A | undefined {
  return prep.asientosRecetario[0] ?? prep.asientoPreparacion?.asiento;
}
