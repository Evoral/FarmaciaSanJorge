/**
 * Pure domain rules for `fsj.lote_archivo_recetas`. Dates are `YYYY-MM-DD` strings to avoid timezone shifts.
 * `DESTRUIDO` only records physical paper destruction; digital records are kept forever (`INV-D02`/`INV-D05` in DB).
 */

export const ESTADOS_LOTE_ARCHIVO = [
  "EN_ARCHIVO",
  "PLAZO_CUMPLIDO",
  "DESTRUCCION_SOLICITADA",
  "DESTRUCCION_AUTORIZADA",
  "DESTRUIDO",
] as const;

export type EstadoLoteArchivoValue = (typeof ESTADOS_LOTE_ARCHIVO)[number];

export const ESTADO_LOTE_ARCHIVO_LABELS: Readonly<Record<EstadoLoteArchivoValue, string>> = {
  EN_ARCHIVO: "En archivo",
  PLAZO_CUMPLIDO: "Plazo cumplido",
  DESTRUCCION_SOLICITADA: "Destrucción solicitada",
  DESTRUCCION_AUTORIZADA: "Destrucción autorizada",
  DESTRUIDO: "Destruido",
};

export function puedeSolicitarDestruccion(estado: EstadoLoteArchivoValue): boolean {
  return estado === "PLAZO_CUMPLIDO";
}

export function puedeAutorizarDestruccion(estado: EstadoLoteArchivoValue): boolean {
  return estado === "DESTRUCCION_SOLICITADA";
}

export function puedeRegistrarDestruccion(estado: EstadoLoteArchivoValue): boolean {
  return estado === "DESTRUCCION_AUTORIZADA";
}

export function estaDestruido(estado: EstadoLoteArchivoValue): boolean {
  return estado === "DESTRUIDO";
}

/** Archivable `EstadoReceta` values (`INV-ARC-006` in DB); local copy due to module boundary. */
export type EstadoRecetaArchivable = "ENTREGADA" | "ANULADA" | "RETIRO_VENCIDO";

export interface RecetaCandidataArchivo {
  estado: string;
  /** `DIGITAL_PDF` recetas have no paper to archive (`openspec/specs/importacion-receta-pdf/spec.md`). */
  origen: string;
  loteArchivoId: string | null;
  /** `YYYY-MM-DD` in the tenant's `zona_horaria` (computed by the repository). */
  fechaIngreso: string;
}

/**
 * Eligible = `ENTREGADA`, `ANULADA`, or `RETIRO_VENCIDO` (`openspec/specs/retiro-vencido/spec.md`), not archived, and `fechaIngreso` in period.
 * `DIGITAL_PDF` recetas are excluded because they have no physical paper (`openspec/specs/importacion-receta-pdf/spec.md`).
 */
export function esRecetaElegibleParaArchivo(receta: RecetaCandidataArchivo, periodoDesde: string, periodoHasta: string): boolean {
  if (receta.origen === "DIGITAL_PDF") return false;
  if (receta.loteArchivoId !== null) return false;
  if (receta.estado !== "ENTREGADA" && receta.estado !== "ANULADA" && receta.estado !== "RETIRO_VENCIDO") return false;
  return receta.fechaIngreso >= periodoDesde && receta.fechaIngreso <= periodoHasta;
}

export type ValidacionFecha = { ok: true } | { ok: false; error: string };

/** Validates authorization step (`INV-D02` in DB). */
export function validarAutorizacionDestruccion(input: { expedienteAutorizacion: string; fechaAutorizacion: string; jornadaActual: string }): ValidacionFecha {
  if (input.expedienteAutorizacion.trim().length === 0) {
    return { ok: false, error: "El número de expediente es obligatorio." };
  }
  if (input.fechaAutorizacion > input.jornadaActual) {
    return { ok: false, error: "La fecha de autorización no puede ser futura." };
  }
  return { ok: true };
}

export function validarRegistroDestruccion(input: { fechaDestruccion: string; fechaAutorizacion: string; jornadaActual: string }): ValidacionFecha {
  if (input.fechaDestruccion > input.jornadaActual) {
    return { ok: false, error: "La fecha de destrucción no puede ser futura." };
  }
  if (input.fechaDestruccion < input.fechaAutorizacion) {
    return { ok: false, error: "La fecha de destrucción no puede ser anterior a la fecha de autorización." };
  }
  return { ok: true };
}
