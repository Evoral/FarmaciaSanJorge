/**
 * Pure rules for preparación insumos (openspec/specs/insumos-preparacion/spec.md).
 */
import { formatNumero } from "@/shared/format/cantidad";

export const TIPOS_INSUMO = ["MATERIAL", "ADICIONAL"] as const;
export type TipoInsumo = (typeof TIPOS_INSUMO)[number];

export type ClaseDroga = "DROGA" | "EXCIPIENTE" | "MATERIAL";

/** Both MATERIAL and ADICIONAL only accept clase MATERIAL; EXCIPIENTE is handled by the preparación's own field. */
export function claseAdmitida(_tipo: TipoInsumo, clase: ClaseDroga): boolean {
  return clase === "MATERIAL";
}

export function nombreTipoInsumo(tipo: TipoInsumo): string {
  return tipo === "MATERIAL" ? "material" : "insumo";
}

export function drogaRepetida(drogaIds: readonly (string | null | undefined)[]): string | null {
  const vistas = new Set<string>();
  for (const id of drogaIds) {
    if (!id) continue;
    if (vistas.has(id)) return id;
    vistas.add(id);
  }
  return null;
}

export function cantidadCapsulas(item: { formaFarmaceutica: string; cantidadUnidades: number }): string | null {
  return item.formaFarmaceutica === "CAPSULA" && item.cantidadUnidades > 0 ? String(item.cantidadUnidades) : null;
}

/** Matches `insumo_preparacion.texto varchar(120)`. */
export const TEXTO_INSUMO_MAX = 120;

export function textoInsumo(drogaNombre: string, cantidad: string, unidadSimbolo: string): string {
  return `${drogaNombre} ${formatNumero(cantidad)} ${unidadSimbolo}`.slice(0, TEXTO_INSUMO_MAX);
}
