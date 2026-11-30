/**
 * Pure `YYYY-MM-DD` date arithmetic using `Date.UTC` so results are immune to the host's local time zone.
 */

const FECHA_ISO_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseIsoDate(fechaIso: string): { y: number; m: number; d: number } {
  const match = FECHA_ISO_PATTERN.exec(fechaIso);
  if (!match) throw new TypeError(`Expected a YYYY-MM-DD date, got: ${fechaIso}`);
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

export function addDiasIso(fechaIso: string, dias: number): string {
  const { y, m, d } = parseIsoDate(fechaIso);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + dias);
  return date.toISOString().slice(0, 10);
}

export function diasEntreIso(desdeIso: string, hastaIso: string): number {
  const desde = parseIsoDate(desdeIso);
  const hasta = parseIsoDate(hastaIso);
  const msPerDay = 24 * 60 * 60 * 1000;
  const desdeMs = Date.UTC(desde.y, desde.m - 1, desde.d);
  const hastaMs = Date.UTC(hasta.y, hasta.m - 1, hasta.d);
  return Math.round((hastaMs - desdeMs) / msPerDay);
}

export interface FueraDeTerminoInput {
  /** Tenant's current business day from `fsj.jornada_actual`. */
  jornadaActual: string;
  fecha: string;
  /** Extra days after the day following the jornada; 0 means only the next day is on time. */
  plazoFirmaDias: number;
}

/**
 * Mirrors `fsj.cierre_diario_calcular_fuera_de_termino` for UI hints only; the DB function remains the source of truth.
 */
export function calcularFueraDeTermino(input: FueraDeTerminoInput): boolean {
  return input.jornadaActual > addDiasIso(input.fecha, 1 + input.plazoFirmaDias);
}

export function calcularAntiguedadDias(fecha: string, jornadaActual: string): number {
  return diasEntreIso(fecha, jornadaActual);
}

export function calcularDemoraDias(fecha: string, jornadaFirma: string): number {
  return diasEntreIso(fecha, jornadaFirma);
}
