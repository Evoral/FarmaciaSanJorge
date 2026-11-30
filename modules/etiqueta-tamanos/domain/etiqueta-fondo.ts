/**
 * Legal requirement: some preparation types (e.g. external use) require a red background.
 * Choice of 5 fixed tones ensures >= 4.5:1 contrast against black text.
 */
import type { FormaFarmaceutica } from "@/modules/recetas/domain/receta";

export interface TonoFondoRojo {
  readonly key: string;
  readonly label: string;
  readonly hex: string;
}

/** 5 tones light-to-strong; black text keeps >= 4.5:1 contrast on each. */
export const TONOS_FONDO_ROJO = [
  { key: "pastel", label: "Rojo pastel", hex: "#fee2e2" },
  { key: "tenue", label: "Rojo tenue", hex: "#fecaca" },
  { key: "suave", label: "Rojo suave", hex: "#fca5a5" },
  { key: "medio", label: "Rojo medio", hex: "#f87171" },
  { key: "intenso", label: "Rojo intenso", hex: "#ef4444" },
] as const satisfies readonly TonoFondoRojo[];

export type TonoFondoRojoKey = (typeof TONOS_FONDO_ROJO)[number]["key"];

/** Tuple for zod and the DB CHECK constraint. */
export const TONOS_FONDO_ROJO_KEYS = ["pastel", "tenue", "suave", "medio", "intenso"] as const satisfies readonly TonoFondoRojoKey[];

export const TONO_FONDO_ROJO_PREDETERMINADO: TonoFondoRojoKey = "pastel";

export interface FondoEtiquetaConfig {
  formasFondoRojo: FormaFarmaceutica[];
  tonoFondoRojo: TonoFondoRojoKey;
}

export const FONDO_ETIQUETA_PREDETERMINADO: FondoEtiquetaConfig = {
  formasFondoRojo: [],
  tonoFondoRojo: TONO_FONDO_ROJO_PREDETERMINADO,
};

export function esTonoFondoRojoValido(key: string): key is TonoFondoRojoKey {
  return TONOS_FONDO_ROJO.some((t) => t.key === key);
}

/** Returns configured red hex when `forma` requires red, `null` (white) otherwise or when `config` is `null`. */
export function colorFondoEtiqueta(forma: string | null | undefined, config: FondoEtiquetaConfig | null): string | null {
  if (!forma || !config || !config.formasFondoRojo.some((f) => f === forma)) return null;
  return (TONOS_FONDO_ROJO.find((t) => t.key === config.tonoFondoRojo) ?? TONOS_FONDO_ROJO[0]).hex;
}
