/**
 * Lab "toma" rules (openspec/specs/reserva-stock-preparacion/spec.md): taking a receta only records who/when
 * (keeping it editable until a preparación is initiated via stock reservation). Items are confirmed together at
 * "Imprimir etiquetas" once all hold a reserva.
 */
import { DomainError } from "@/shared/errors";
import type { EstadoReceta } from "@/modules/recetas/domain/receta";

export const ESTADOS_RECETA_EN_LABORATORIO: ReadonlySet<EstadoReceta> = new Set(["PENDIENTE_PREPARACION", "EN_PREPARACION"]);

/** Includes PREPARADA so the workspace stays readable (read-only) for printing and reprinting etiquetas. */
export const ESTADOS_RECETA_VISIBLES_EN_TOMA: ReadonlySet<EstadoReceta> = new Set([...ESTADOS_RECETA_EN_LABORATORIO, "PREPARADA"]);

export interface EstadoItemParaToma {
  posicion: number;
  iniciada: boolean;
  confirmada: boolean;
}

export interface RecetaParaToma {
  numeroInterno: string;
  estado: EstadoReceta;
  tomadaPorId: string | null;
  tomadaPorNombre: string | null;
  tomadaEnTexto: string | null;
  items: readonly EstadoItemParaToma[];
}

export function itemNecesitaPreparacion(item: Pick<EstadoItemParaToma, "iniciada" | "confirmada">): boolean {
  return !item.iniciada && !item.confirmada;
}

export function validarTomarReceta(receta: RecetaParaToma, usuarioId: string): void {
  if (!ESTADOS_RECETA_EN_LABORATORIO.has(receta.estado)) {
    throw new DomainError(`La receta Nº ${receta.numeroInterno} no se puede tomar: no está pendiente de preparación.`);
  }
  if (receta.tomadaPorId !== null) {
    const cuando = receta.tomadaEnTexto ? ` el ${receta.tomadaEnTexto}` : "";
    throw new DomainError(
      receta.tomadaPorId === usuarioId
        ? `Ya tomaste la receta Nº ${receta.numeroInterno}${cuando}. Está en la pestaña En curso.`
        : `La receta Nº ${receta.numeroInterno} ya fue tomada por ${receta.tomadaPorNombre ?? "otro usuario"}${cuando}.`,
    );
  }
  if (!receta.items.some(itemNecesitaPreparacion)) {
    throw new DomainError(`La receta Nº ${receta.numeroInterno} no tiene ítems pendientes de preparación.`);
  }
}

export function validarCancelarToma(receta: Pick<RecetaParaToma, "numeroInterno" | "tomadaPorId" | "items">): void {
  if (receta.tomadaPorId === null) {
    throw new DomainError(`La receta Nº ${receta.numeroInterno} no está tomada.`);
  }
  const confirmado = receta.items.find((item) => item.confirmada);
  if (confirmado) {
    throw new DomainError(`El ítem ${confirmado.posicion} ya está confirmado y asentado en el libro recetario: la toma no se puede cancelar.`);
  }
  const enCurso = receta.items.find((item) => item.iniciada);
  if (enCurso) {
    throw new DomainError(`Primero hay que liberar la reserva de stock (o descartar la preparación en curso) del ítem ${enCurso.posicion}.`);
  }
}

export function etiquetaProgreso(confirmados: number, total: number): string {
  return total === 1 ? `${confirmados} de 1 ítem confirmado` : `${confirmados} de ${total} ítems confirmados`;
}

/** RESERVADA = INICIADA with stock reserva; EN_CONFIRMACION = legacy INICIADA without reservas (confirmed on its own screen). */
export type EstadoItemToma = "PENDIENTE" | "EN_CONFIRMACION" | "RESERVADA" | "CONFIRMADA";

export const ESTADO_ITEM_TOMA_LABELS: Readonly<Record<EstadoItemToma, string>> = {
  PENDIENTE: "Pendiente",
  EN_CONFIRMACION: "Confirmación en curso",
  RESERVADA: "Stock reservado",
  CONFIRMADA: "Confirmada",
};

export function estadoItemToma(preparacion: { estado: "INICIADA" | "CONFIRMADA"; reservas: readonly unknown[] } | null): EstadoItemToma {
  if (!preparacion) return "PENDIENTE";
  if (preparacion.estado === "CONFIRMADA") return "CONFIRMADA";
  return preparacion.reservas.length > 0 ? "RESERVADA" : "EN_CONFIRMACION";
}

export function itemsSinReserva(estados: readonly EstadoItemToma[]): number[] {
  return estados.flatMap((estado, i) => (estado === "CONFIRMADA" || estado === "RESERVADA" ? [] : [i + 1]));
}

export function mensajeItemsSinReserva(numeros: readonly number[]): string {
  const sujeto =
    numeros.length === 1 ? `el ítem ${numeros[0]} no tiene` : `los ítems ${numeros.slice(0, -1).join(", ")} y ${numeros[numeros.length - 1]} no tienen`;
  return `No se pueden imprimir las etiquetas: ${sujeto} stock reservado. Reservá el stock de todos los ítems para imprimirlas.`;
}

export function hrefToma(recetaId: string): string {
  return `/preparaciones/recetas/${recetaId}`;
}

/** URL flag to open "Imprimir etiquetas" on load (openspec/specs/reserva-stock-preparacion/spec.md R26). */
export const PARAM_IMPRIMIR = "imprimir";

export function hrefImprimirEtiquetas(recetaId: string): string {
  return `${hrefToma(recetaId)}?${PARAM_IMPRIMIR}=1`;
}

/** Keeps `estado=INICIADA` in URLs so existing links keep working. */
export const HREF_EN_CURSO = "/preparaciones?estado=INICIADA";

/** Returns to the toma workspace while the receta is taken and still has unconfirmed ítems in the lab; otherwise to the list tab. */
export function hrefVolverDePreparacion(
  estadoPreparacion: string,
  receta: { recetaId: string; estado: EstadoReceta; tomada: boolean; itemsSinConfirmar: number } | null,
): string {
  if (receta && receta.tomada && receta.itemsSinConfirmar > 0 && ESTADOS_RECETA_EN_LABORATORIO.has(receta.estado)) {
    return hrefToma(receta.recetaId);
  }
  return `/preparaciones?estado=${estadoPreparacion}`;
}

export function resumenItemsPendientes(nombres: readonly string[], totalItems: number): string {
  const lista = nombres.length <= 3 ? nombres.join(" · ") : `${nombres.length} ítems`;
  return nombres.length < totalItems ? `${lista} (${nombres.length} de ${totalItems} pendientes)` : lista;
}
