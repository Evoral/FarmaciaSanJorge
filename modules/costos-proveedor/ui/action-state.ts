import type { VistaPreviaLista } from "../domain/importacion-lista";

export type CostoProveedorActionState = { status: "idle" } | { status: "error"; message: string; fields?: string[] } | { status: "success"; message?: string };

export interface CostoVigenteResumen {
  id: string;
  precioInformado: string;
  unidadPrecioId: string;
  unidadPrecioSimbolo: string;
  costoUnitario: string;
  alicuotaIva: string;
  precioInformadoConIva: string;
  fechaPrecio: string;
  listaNombreArchivo: string | null;
}

export type CostoVigenteDelParState = { status: "ok"; costo: CostoVigenteResumen | null } | { status: "error"; message: string };

export type LeerListaState = { status: "idle" } | { status: "success"; vista: VistaPreviaLista } | { status: "error"; message: string; fields?: string[] };

export const IDLE_LEER_LISTA_STATE: LeerListaState = { status: "idle" };
