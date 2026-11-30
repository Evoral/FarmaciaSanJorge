/**
 * Suggests a product's `clase` from its name as a default; the user always confirms it (e.g. lactose can be an active
 * ingredient). Once in the catalog, `clase` comes from the DB, never from here.
 */
import { normalizarTexto } from "./normalizar";
import type { ClaseDroga } from "./droga";

export interface SugerenciaClase {
  clase: Exclude<ClaseDroga, "DROGA">;
  motivo: string;
}

/** Order matters: the first matching rule wins ("frasco de alcohol" is a MATERIAL). */
const REGLAS: readonly { clase: SugerenciaClase["clase"]; palabras: readonly string[] }[] = [
  {
    clase: "MATERIAL",
    palabras: ["capsula", "capsulas", "caps", "gelatina dura", "envase", "frasco", "pote", "tapa", "gotero", "sobre", "blister", "etiqueta"],
  },
  {
    clase: "EXCIPIENTE",
    palabras: [
      "excipiente",
      "alcohol",
      "glicerina",
      "glicerol",
      "vaselina",
      "propilenglicol",
      "polietilenglicol",
      "lactosa",
      "almidon",
      "celulosa microcristalina",
      "estearato de magnesio",
      "dioxido de silicio",
      "aerosil",
      "talco",
      "manitol",
      "sacarosa",
      "agua purificada",
      "agua destilada",
      "base crema",
      "base gel",
      "crema base",
      "gel base",
      "emulsion base",
    ],
  },
];

export function sugerirClase(nombre: string): SugerenciaClase | null {
  const texto = ` ${normalizarTexto(nombre).replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  for (const regla of REGLAS) {
    const palabra = regla.palabras.find((p) => texto.includes(` ${p} `));
    if (palabra) return { clase: regla.clase, motivo: palabra };
  }
  return null;
}
