import type { DescripcionDeMetodo, MetodoVerificacion } from "./metodo";
import { DESCRIPCION_HUELLA } from "./metodos/huella";
import { DESCRIPCION_PIN } from "./metodos/pin";

export const METODOS: { [M in MetodoVerificacion]: DescripcionDeMetodo<M> } = {
  PIN: DESCRIPCION_PIN,
  HUELLA: DESCRIPCION_HUELLA,
};

export const METODOS_VERIFICACION = Object.keys(METODOS) as [MetodoVerificacion, ...MetodoVerificacion[]];

export const METODO_POR_DEFECTO = "PIN" as const satisfies MetodoVerificacion;
