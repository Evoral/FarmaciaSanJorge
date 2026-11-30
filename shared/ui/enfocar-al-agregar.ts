"use client";

/**
 * Focuses the first field of a newly added `data-fila` row inside `flushSync`
 * so the user types immediately after clicking "Agregar ...".
 */
import { flushSync } from "react-dom";

const CAMPO = 'input:not([type="hidden"]):not([disabled]):not([readonly]), select:not([disabled]), textarea:not([disabled]):not([readonly])';

export function agregarYEnfocar(agregar: () => void, destino: () => Element | null | undefined): void {
  flushSync(agregar);
  const elemento = destino();
  if (!elemento) return;
  const campo = elemento.matches(CAMPO) ? elemento : elemento.querySelector(CAMPO);
  if (campo instanceof HTMLElement) campo.focus();
}

export function filaDeLista(lista: string, indice = -1): Element | undefined {
  return Array.from(document.querySelectorAll(`[data-fila="${CSS.escape(lista)}"]`)).at(indice);
}
