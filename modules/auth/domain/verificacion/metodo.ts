/** Contract for empleado identity verification in a cuenta de sector (openspec/specs/cuentas-de-sector/spec.md). */
export type PruebaDeIdentidad = { metodo: "PIN"; pin: string } | { metodo: "HUELLA"; huella: string };

export type MetodoVerificacion = PruebaDeIdentidad["metodo"];

export type PruebaDe<M extends MetodoVerificacion> = Extract<PruebaDeIdentidad, { metodo: M }>;

export type ClaveDePrueba<M extends MetodoVerificacion> = Exclude<keyof PruebaDe<M>, "metodo">;

/** `NO_RECONOCIDA`: matches no eligible empleado. `AMBIGUA`: matches multiple (legacy duplicate PINs) -- never attributed to either. */
export type RechazoIdentificacion = "NO_RECONOCIDA" | "AMBIGUA";

export type ResultadoIdentificacion = { ok: true; usuarioId: string } | { ok: false; motivo: RechazoIdentificacion };

/** Proof alone identifies the acting empleado (no user selector); `TContexto` keeps infrastructure types out of domain. */
export interface IdentificadorDeEmpleado<M extends MetodoVerificacion, TContexto> {
  readonly metodo: M;
  identificar(contexto: TContexto, prueba: PruebaDe<M>): Promise<ResultadoIdentificacion>;
}

interface DescripcionBase<M extends MetodoVerificacion> {
  readonly metodo: M;
  readonly etiqueta: string;
  readonly claves: readonly ClaveDePrueba<M>[];
  readonly siempreHabilitado: boolean;
}

/** Whole sentences, not fragments: the noun's gender and article differ per method. */
export interface TextosDeCredencial {
  /** Lowercase noun after "de"/"usa": "huella". */
  readonly sustantivo: string;
  /** Status badge when enrolled ("Registrada"). */
  readonly registrada: string;
  readonly guardada: string;
  readonly eliminada: string;
  readonly noRegistrada: string;
}

/** A method whose code lives in `usuario` itself (the PIN) and has its own enrollment flow. */
export interface DescripcionSinCredencial<M extends MetodoVerificacion> extends DescripcionBase<M> {
  readonly credencial: false;
}

/** A method enrolled through the generic credential flow (`fsj.credencial_operador`). */
export interface DescripcionDeCredencial<M extends MetodoVerificacion> extends DescripcionBase<M> {
  readonly credencial: true;
  readonly validar: (codigo: string) => string[];
  readonly textos: TextosDeCredencial;
}

export type DescripcionDeMetodo<M extends MetodoVerificacion> = DescripcionSinCredencial<M> | DescripcionDeCredencial<M>;
