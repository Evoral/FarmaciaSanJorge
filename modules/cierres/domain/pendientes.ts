/**
 * Jornadas with no unsigned VIGENTE asientos (recetario or contralor) do not require a signature, though signing an empty jornada remains allowed by the DB.
 */
export interface JornadaConAsientos {
  fecha: string;
  cantidadRecetario: number;
  cantidadContralor: number;
}

export function requiereFirma(jornada: JornadaConAsientos): boolean {
  return jornada.cantidadRecetario > 0 || jornada.cantidadContralor > 0;
}

export function filtrarJornadasQueRequierenFirma(jornadas: readonly JornadaConAsientos[]): JornadaConAsientos[] {
  return jornadas.filter(requiereFirma);
}
