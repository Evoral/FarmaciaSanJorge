/** Check Catálogo first because its header also has `Descripción` and `Precio` (openspec/specs/costos-proveedor/spec.md R16). */
import { esListaCatalogo, parsearListaCatalogo } from "./lista-catalogo";
import { parsearListaCrystal } from "./lista-xlsx-crystal";
import type { FilaCruda, ResultadoParseoLista } from "./lista-xlsx-crystal";

export function parsearLista(filas: readonly FilaCruda[]): ResultadoParseoLista {
  return esListaCatalogo(filas) ? parsearListaCatalogo(filas) : parsearListaCrystal(filas);
}
