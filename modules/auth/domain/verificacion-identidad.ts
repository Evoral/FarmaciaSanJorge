/** Contract for empleado identity verification in a cuenta de sector (openspec/specs/cuentas-de-sector/spec.md). */
export const METODOS_VERIFICACION = ["PIN"] as const;

export type MetodoVerificacion = (typeof METODOS_VERIFICACION)[number];

export type PruebaDeIdentidad = { metodo: "PIN"; pin: string };

export type PruebaDe<M extends MetodoVerificacion> = Extract<PruebaDeIdentidad, { metodo: M }>;

/** `NO_RECONOCIDA`: matches no eligible empleado. `AMBIGUA`: matches multiple (legacy duplicate PINs) -- never attributed to either. */
export type RechazoIdentificacion = "NO_RECONOCIDA" | "AMBIGUA";

export type ResultadoIdentificacion = { ok: true; usuarioId: string } | { ok: false; motivo: RechazoIdentificacion };

/** Proof alone identifies the acting empleado (no user selector); `TContexto` keeps infrastructure types out of domain. */
export interface IdentificadorDeEmpleado<M extends MetodoVerificacion, TContexto> {
  readonly metodo: M;
  identificar(contexto: TContexto, prueba: PruebaDe<M>): Promise<ResultadoIdentificacion>;
}
