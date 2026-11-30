/**
 * Libro recetario per day (openspec/specs/libro-recetario-y-contralor/spec.md, "Libro por día"):
 * days without recetas are not a debt; a past day owes its firma if it still has a VIGENTE asiento without cierre.
 */
export type EstadoJornadaLibro = "FIRMADA" | "SIN_FIRMAR" | "EN_CURSO" | "SIN_VIGENTES";

export const ESTADO_JORNADA_LIBRO_LABELS: Record<EstadoJornadaLibro, string> = {
  FIRMADA: "Firmada",
  SIN_FIRMAR: "Sin firmar",
  EN_CURSO: "En curso",
  SIN_VIGENTES: "Sin asientos vigentes",
};

export function estadoJornadaLibro(input: { fecha: string; jornadaActual: string; firmada: boolean; vigentesSinFirmar: number }): EstadoJornadaLibro {
  if (input.firmada) return "FIRMADA";
  // The jornada in progress is signed the day after, so it is not a debt yet.
  if (input.fecha >= input.jornadaActual) return "EN_CURSO";
  return input.vigentesSinFirmar > 0 ? "SIN_FIRMAR" : "SIN_VIGENTES";
}
