import { mensajeGlobalParaInvariante } from "@/shared/errors/mensajes-invariantes";

export const MENSAJES_INVARIANTES_ANULACION: Readonly<Record<string, string>> = {
  "INV-L02": "La jornada del asiento ya está firmada; corresponde un asiento rectificativo.",
  "INV-L09": "El asiento ya no está vigente: no se puede anular de nuevo.",
  "INV-U05": "El Director Técnico indicado no está vigente hoy.",
};

const MENSAJE_GENERICO = "No se pudo anular el asiento: se violó una regla del sistema. Contactá al administrador si el problema persiste.";

export function mensajeParaInvarianteAnulacion(codigo: string): string {
  return MENSAJES_INVARIANTES_ANULACION[codigo] ?? mensajeGlobalParaInvariante(codigo) ?? MENSAJE_GENERICO;
}

export const MENSAJES_INVARIANTES_RECTIFICACION: Readonly<Record<string, string>> = {
  "INV-L18": "El asiento original debe ser de origen sistema y pertenecer a una jornada ya firmada, anterior a la de hoy.",
  "INV-L21": "No se pudo autorizar el asiento rectificativo: falta o es inválida la autorización.",
  "INV-U05": "El Director Técnico indicado no está vigente hoy.",
};

const MENSAJE_GENERICO_RECTIFICACION =
  "No se pudo generar el asiento rectificativo: se violó una regla del sistema. Contactá al administrador si el problema persiste.";

export function mensajeParaInvarianteRectificacion(codigo: string): string {
  return MENSAJES_INVARIANTES_RECTIFICACION[codigo] ?? mensajeGlobalParaInvariante(codigo) ?? MENSAJE_GENERICO_RECTIFICACION;
}

export const MENSAJES_INVARIANTES_NUMERACION: Readonly<Record<string, string>> = {
  "INV-L26": "La numeración de este libro ya quedó fija con el primer cierre firmado: no se puede cambiar.",
};

const MENSAJE_GENERICO_NUMERACION = "No se pudo cambiar la numeración del libro: se violó una regla del sistema. Contactá al administrador si el problema persiste.";

export function mensajeParaInvarianteNumeracion(codigo: string): string {
  return MENSAJES_INVARIANTES_NUMERACION[codigo] ?? mensajeGlobalParaInvariante(codigo) ?? MENSAJE_GENERICO_NUMERACION;
}
