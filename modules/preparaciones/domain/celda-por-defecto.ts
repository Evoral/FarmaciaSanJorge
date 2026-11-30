/**
 * Default cell in the "Imprimir etiquetas" dialog (openspec/specs/hoja-etiquetas/spec.md R11):
 * advances in reading order only for the same size, since grids of different sizes are not comparable.
 */
import { siguienteCelda } from "@/modules/etiqueta-tamanos/domain/etiqueta-hoja";
import type { Celda, Grilla } from "@/modules/etiqueta-tamanos/domain/etiqueta-hoja";

export interface UltimaImpresion {
  tamanoId: string;
  celda: Celda;
}

export function celdaPorDefecto(grilla: Grilla, tamanoId: string, ultima: UltimaImpresion | null): Celda {
  if (!ultima || ultima.tamanoId !== tamanoId) return { columna: 1, fila: 1 };
  return siguienteCelda(grilla, ultima.celda);
}
