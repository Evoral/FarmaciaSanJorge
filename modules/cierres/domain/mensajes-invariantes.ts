import { mensajeGlobalParaInvariante } from "@/shared/errors/mensajes-invariantes";

export const MENSAJES_INVARIANTES_FIRMA: Readonly<Record<string, string>> = {
  "INV-C01": "Esa jornada ya fue firmada.",
  "INV-C18": "La firma quedaría fuera de término: indicá el motivo de la demora.",
  "INV-C19": "No se puede firmar fuera de orden: hay una jornada anterior sin firmar (recetario o contralor).",
  "INV-C21": "Solo se puede firmar una jornada anterior a hoy: el cierre diario se hace al día siguiente.",
  "INV-U04": "No tenés una designación de Director Técnico vigente para esa fecha.",
};

const MENSAJE_GENERICO_FIRMA =
  "No se pudo firmar el cierre: se violó una regla del sistema. Contactá al administrador si el problema persiste.";

export function mensajeParaInvarianteFirma(codigo: string): string {
  return MENSAJES_INVARIANTES_FIRMA[codigo] ?? mensajeGlobalParaInvariante(codigo) ?? MENSAJE_GENERICO_FIRMA;
}
