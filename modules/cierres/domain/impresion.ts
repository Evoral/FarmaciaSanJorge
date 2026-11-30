/**
 * Print order of the libro's daily sheets (openspec/specs/libro-recetario-y-contralor/spec.md, "Impresión"):
 * while a signed jornada has never been printed, no later jornada can be printed or reprinted.
 */
import { formatFechaIso } from "@/shared/format/fecha";

/** `primerSinImprimir`: oldest signed jornada never printed, or `null` if all were printed. */
export function puedeImprimirJornada(fecha: string, primerSinImprimir: string | null): boolean {
  return primerSinImprimir === null || fecha <= primerSinImprimir;
}

export function mensajeImpresionFueraDeOrden(primerSinImprimir: string): string {
  return `Primero imprimí la hoja del ${formatFechaIso(primerSinImprimir)}: las hojas del libro se imprimen en orden.`;
}
