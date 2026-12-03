import type { DescripcionDeCredencial } from "../metodo";

/** Minimum length of a keyboard-wedge reader code (spec "Método huella"). */
export const HUELLA_LONGITUD_MINIMA = 6;
/** Upper bound of a huella code: a reader typing more than this is misconfigured. */
export const HUELLA_LONGITUD_MAXIMA = 128;

export function validateCodigoHuella(codigo: string): string[] {
  if (codigo.length === 0) {
    return ["Ingresá el código de la huella."];
  }
  if (codigo.length < HUELLA_LONGITUD_MINIMA) {
    return [`El código de la huella debe tener al menos ${HUELLA_LONGITUD_MINIMA} caracteres.`];
  }
  if (codigo.length > HUELLA_LONGITUD_MAXIMA) {
    return [`El código de la huella no puede superar los ${HUELLA_LONGITUD_MAXIMA} caracteres.`];
  }
  return [];
}

export const DESCRIPCION_HUELLA: DescripcionDeCredencial<"HUELLA"> = {
  metodo: "HUELLA",
  etiqueta: "Huella",
  claves: ["huella"],
  siempreHabilitado: false,
  credencial: true,
  validar: validateCodigoHuella,
  textos: {
    sustantivo: "huella",
    registrada: "Registrada",
    guardada: "Huella guardada.",
    eliminada: "Huella eliminada.",
    noRegistrada: "El usuario no tiene una huella registrada.",
  },
};
