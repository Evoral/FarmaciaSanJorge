/**
 * Direct anulación rules (openspec/specs/libro-recetario-y-contralor/spec.md §1): refused while a CONFIRMADA
 * preparación has an active SISTEMA asiento (must be annulled from Libro, which auto-annuls the receta)
 * or while an INICIADA preparación exists (confirming it would register an asiento for an ANULADA receta).
 */
import { esEstadoTerminal } from "./receta";
import type { EstadoReceta } from "./receta";

export const MENSAJE_ANULACION_BLOQUEADA_POR_LIBRO =
  "Esta receta ya tiene preparaciones registradas en el libro recetario. Para anularla, dejá sin efecto esos asientos desde el Libro recetario (requiere autorización del Director Técnico). La receta se anulará automáticamente.";

export const AYUDA_ANULACION_PERMITIDA = "La receta quedará anulada y no se podrá preparar ni entregar.";

export function mensajePreparacionEnCurso(item: number): string {
  return `No se puede anular la receta: el ítem ${item} tiene una preparación en curso. Liberá la reserva de stock desde la receta en Preparaciones ("Liberar reserva" en el ítem ${item}) y volvé a intentar.`;
}

export interface AsientoEnEfectoRef {
  itemRecetaId: string;
  asientoId: string;
  numeroCorrelativo: string;
}

export interface AsientoBloqueante {
  asientoId: string;
  numeroCorrelativo: string;
  /** 1-based positions in `itemIds`: one for legacy per-ítem asientos, or all covered ítems for por-receta ones. */
  items: number[];
}

export type DecisionAnulacion =
  | { tipo: "terminal" }
  | { tipo: "bloqueada-libro"; asientos: AsientoBloqueante[] }
  | { tipo: "bloqueada-preparacion"; item: number }
  | { tipo: "permitida" };

export function decidirAnulacion(input: {
  estado: EstadoReceta;
  itemIds: readonly string[];
  asientosEnEfecto: readonly AsientoEnEfectoRef[];
  itemsConPreparacionIniciada: readonly string[];
}): DecisionAnulacion {
  if (esEstadoTerminal(input.estado)) return { tipo: "terminal" };
  const numero = (itemRecetaId: string) => input.itemIds.indexOf(itemRecetaId) + 1;
  if (input.asientosEnEfecto.length > 0) {
    // Deduplicate by asientoId: a por-receta asiento appears once per item it covers.
    const asientos = new Map<string, AsientoBloqueante>();
    for (const a of input.asientosEnEfecto) {
      const bloqueante = asientos.get(a.asientoId) ?? { asientoId: a.asientoId, numeroCorrelativo: a.numeroCorrelativo, items: [] };
      bloqueante.items.push(numero(a.itemRecetaId));
      asientos.set(a.asientoId, bloqueante);
    }
    return { tipo: "bloqueada-libro", asientos: [...asientos.values()].map((a) => ({ ...a, items: [...a.items].sort((x, y) => x - y) })) };
  }
  const enCurso = input.itemIds.findIndex((id) => input.itemsConPreparacionIniciada.includes(id));
  if (enCurso >= 0) return { tipo: "bloqueada-preparacion", item: enCurso + 1 };
  return { tipo: "permitida" };
}
