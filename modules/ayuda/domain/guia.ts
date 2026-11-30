import type { Permiso } from "@/shared/auth/authorize";

export type DetalleEntradaGuia = {
  readonly tema: string;
  readonly texto: string;
};

export type EntradaGuia = {
  readonly id: string; // stable slug used as the model's enum value
  readonly titulo: string;
  readonly permisos: readonly Permiso[]; // all required
  readonly ruta: string; // static app route, no dynamic segments
  readonly pasos: string; // always sent to the model
  readonly detalles?: readonly DetalleEntradaGuia[]; // sent only when this entry is in focus
  readonly spec?: string;
};

export type GuiaAyuda = readonly EntradaGuia[];
