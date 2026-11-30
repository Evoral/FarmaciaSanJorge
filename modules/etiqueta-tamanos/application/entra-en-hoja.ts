/**
 * Fit rule (`openspec/specs/hoja-etiquetas/spec.md` R5): caller holds `lockEtiquetaHojaCompartida` so no sheet edit commits concurrently.
 */
import { ValidationError } from "@/shared/errors";
import { areaUtilMm, camposQueNoEntran, entraEnHoja, formatearHoja } from "../domain/etiqueta-hoja";
import type { HojaEtiqueta } from "../domain/etiqueta-hoja";
import { formatearMedidas } from "../domain/etiqueta-tamano";
import type { TamanoEtiqueta } from "../domain/etiqueta-tamano";

export function mensajeNoEntraEnHoja(hoja: HojaEtiqueta): string {
  return `El tamaño no entra en la hoja (${formatearHoja(hoja)}): el máximo es ${formatearMedidas(areaUtilMm(hoja))}.`;
}

export function exigirQueEntreEnHoja(hoja: HojaEtiqueta, tamano: TamanoEtiqueta): void {
  if (entraEnHoja(hoja, tamano)) return;
  throw new ValidationError(mensajeNoEntraEnHoja(hoja), { fields: camposQueNoEntran(hoja, tamano) });
}
