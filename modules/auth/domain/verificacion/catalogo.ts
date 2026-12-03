import type { DescripcionDeCredencial, DescripcionDeMetodo, MetodoVerificacion } from "./metodo";
import { DESCRIPCION_HUELLA } from "./metodos/huella";
import { DESCRIPCION_PIN } from "./metodos/pin";

const DESCRIPCIONES = {
  PIN: DESCRIPCION_PIN,
  HUELLA: DESCRIPCION_HUELLA,
} satisfies { [M in MetodoVerificacion]: DescripcionDeMetodo<M> };

export const METODOS: { [M in MetodoVerificacion]: DescripcionDeMetodo<M> } = DESCRIPCIONES;

/** Derived from each descriptor's declared type, so a method's UI and server entries can require enrollment pieces. */
export type MetodoConCredencial = {
  [M in MetodoVerificacion]: (typeof DESCRIPCIONES)[M] extends DescripcionDeCredencial<M> ? M : never;
}[MetodoVerificacion];

export const METODOS_VERIFICACION = Object.keys(METODOS) as [MetodoVerificacion, ...MetodoVerificacion[]];

export const METODOS_SIEMPRE_HABILITADOS: readonly MetodoVerificacion[] = METODOS_VERIFICACION.filter(
  (metodo) => METODOS[metodo].siempreHabilitado,
);

export const METODOS_CONFIGURABLES: readonly MetodoVerificacion[] = METODOS_VERIFICACION.filter(
  (metodo) => !METODOS[metodo].siempreHabilitado,
);

export function esMetodoVerificacion(metodo: string): metodo is MetodoVerificacion {
  return Object.hasOwn(METODOS, metodo);
}

export function esMetodoConfigurable(metodo: string): metodo is MetodoVerificacion {
  return Object.hasOwn(METODOS, metodo) && !METODOS[metodo as MetodoVerificacion].siempreHabilitado;
}

export function esMetodoConCredencial(metodo: string): metodo is MetodoConCredencial {
  return Object.hasOwn(METODOS, metodo) && METODOS[metodo as MetodoVerificacion].credencial;
}

export const METODOS_CON_CREDENCIAL: readonly MetodoConCredencial[] = METODOS_VERIFICACION.filter(esMetodoConCredencial);

export type DescripcionDeAlgunaCredencial = { [M in MetodoConCredencial]: DescripcionDeCredencial<M> }[MetodoConCredencial];

export function descripcionDeCredencial(metodo: MetodoConCredencial): DescripcionDeAlgunaCredencial {
  return DESCRIPCIONES[metodo];
}

export const METODO_POR_DEFECTO = "PIN" as const satisfies MetodoVerificacion;
