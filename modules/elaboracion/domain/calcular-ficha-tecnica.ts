/**
 * SOURCE OF TRUTH: openspec/specs/ficha-tecnica/spec.md (rules R1-R9, validations V1-V9).
 * No rounding to the balance here (R8): `cantidadAPesar` is the active ingredient at full Decimal precision;
 * `pesada-real` rounds the physical partida weight (active * 100 / potencia) so small diluted doses don't round to 0.
 */
import { Decimal, dec } from "@/shared/decimal";
import { DomainError } from "@/shared/errors";
import { cantidadDesdeConcentracion, problemaConcentracion, textoConcentracion } from "./concentracion";
import { ordenarComponentes } from "./orden-componentes";

export type TipoMagnitud = "MASA" | "VOLUMEN" | "UNIDADES" | "ACTIVIDAD";

/** `factorABase` is the value in the magnitude's base unit per 1 of this unit (1 for the base unit itself). */
export interface UnidadMedidaRef {
  id: string;
  tipoMagnitud: TipoMagnitud;
  factorABase: Decimal | string | number;
  /** Only used to write a concentration line's `prescripcion` text ("5 % × 30 mL"). */
  simbolo?: string;
}

/** Only CAPSULA/COMPRIMIDO are special-cased as capsular forms by R3/R5/V4; all others behave identically. */
export type FormaFarmaceutica =
  | "CAPSULA"
  | "COMPRIMIDO"
  | "CREMA"
  | "GEL"
  | "UNGUENTO"
  | "JARABE"
  | "SOLUCION_USO_INTERNO"
  | "SOLUCION_USO_EXTERNO"
  | "SUSPENSION"
  | "POLVO"
  | "OVULO"
  | "SUPOSITORIO"
  | "LOCION";

const FORMAS_CAPSULARES: ReadonlySet<FormaFarmaceutica> = new Set(["CAPSULA", "COMPRIMIDO"]);

export type ModoExpresion = "TOTAL" | "POR_DOSIS" | "CS" | "CSP" | "CONCENTRACION";

export interface ItemRecetaInput {
  formaFarmaceutica: FormaFarmaceutica;
  cantidadTotal: Decimal | string | number | null;
  unidadTotal: UnidadMedidaRef | null;
  cantidadUnidades: number;
  /** Default 1 ("1/2 dosis" = 0.5) -- caller passes the resolved value (DB default), not omitted. */
  fraccionDosisPorUnidad: Decimal | string | number;
}

export interface ComponenteInput {
  drogaId: string;
  /** Frozen snapshot (INV-F05) passed straight through to the output line. */
  drogaNombre: string;
  cantidad: Decimal | string | number | null;
  unidadMedida: UnidadMedidaRef;
  modoExpresion: ModoExpresion;
  /** CONCENTRACION only: denominator unit of a "per unit" concentration (mg/mL -> mL); null/omitted means %. */
  unidadReferencia?: UnidadMedidaRef | null;
  /** 0-based load order (`ordenarComponentes`); null for legacy rows without load order. */
  posicion?: number | null;
}

export interface ParametrosPesaje {
  excesoPesadaPorcentaje: Decimal | string | number;
}

export interface LineaPesajeCalculada {
  drogaId: string;
  drogaNombre: string;
  cantidadTeorica: Decimal | null;
  excesoAplicado: Decimal;
  cantidadAPesar: Decimal | null;
  /** Always the BASE unit of the line's magnitude (spec: "unidad base de la magnitud"), never the unit the component was declared in. */
  unidadMedida: UnidadMedidaRef;
  esEnraseManual: boolean;
  /** 0-based position in `ordenarComponentes` order (with CSP last). */
  orden: number;
  /** Concentration prescription breakdown ("5 % × 30 mL"); null/omitted otherwise. */
  prescripcion?: string | null;
}

/** One of V1-V11 from the spec. `validationCode` is the exact `V<n>` token -- assert on it in tests, not on message text. */
export class FichaTecnicaValidationError extends DomainError {
  constructor(
    public readonly validationCode: string,
    message: string,
  ) {
    super(`${validationCode}: ${message}`);
    this.name = "FichaTecnicaValidationError";
  }
}

function fail(code: string, message: string): never {
  throw new FichaTecnicaValidationError(code, message);
}

/** R9: converts `valor` to `unidad`'s magnitude base unit. */
function aBase(valor: Decimal, unidad: UnidadMedidaRef): Decimal {
  return valor.times(dec(unidad.factorABase));
}

/** R7 + R8 (unrounded active quantity). */
function calcularLineaNoManual(
  c: ComponenteInput,
  orden: number,
  teorica: Decimal,
  excesoPct: Decimal,
  unidadBase: UnidadMedidaRef,
  prescripcion: string | null = null,
): LineaPesajeCalculada {
  return {
    drogaId: c.drogaId,
    drogaNombre: c.drogaNombre,
    cantidadTeorica: teorica,
    excesoAplicado: excesoPct,
    cantidadAPesar: teorica.times(dec(1).plus(excesoPct.dividedBy(100))),
    unidadMedida: unidadBase,
    esEnraseManual: false,
    orden,
    prescripcion,
  };
}

function calcularLineaManual(c: ComponenteInput, orden: number, unidadBase: UnidadMedidaRef, excesoPct: Decimal): LineaPesajeCalculada {
  return {
    drogaId: c.drogaId,
    drogaNombre: c.drogaNombre,
    cantidadTeorica: null,
    excesoAplicado: excesoPct,
    cantidadAPesar: null,
    unidadMedida: unidadBase,
    esEnraseManual: true,
    orden,
    prescripcion: null,
  };
}

/** Generates LineaPesaje rows for one ItemReceta (rules R1-R9, validations V1-V9 in `openspec/specs/ficha-tecnica/spec.md`). */
export function calcularFichaTecnica(
  item: ItemRecetaInput,
  componentes: ComponenteInput[],
  parametros: ParametrosPesaje,
  unidadesBase: Record<TipoMagnitud, UnidadMedidaRef>,
): LineaPesajeCalculada[] {
  // V1
  if (componentes.length === 0) {
    fail("V1", "item_receta has no components");
  }

  // V8
  const fraccion = dec(item.fraccionDosisPorUnidad);
  if (fraccion.lessThanOrEqualTo(0) || fraccion.greaterThan(1)) {
    fail("V8", `fraccionDosisPorUnidad must be in (0, 1], got ${fraccion.toString()}`);
  }

  // V9
  if (!Number.isInteger(item.cantidadUnidades) || item.cantidadUnidades <= 0) {
    fail("V9", `cantidadUnidades must be a positive integer, got ${item.cantidadUnidades}`);
  }

  // Weigh CSP last regardless of load order because it is the enrase.
  const porCarga = ordenarComponentes(componentes);
  const ordenados = [...porCarga.filter((c) => c.modoExpresion !== "CSP"), ...porCarga.filter((c) => c.modoExpresion === "CSP")];

  // V6 / V7, per component.
  for (const c of ordenados) {
    const requiereCantidad = c.modoExpresion === "TOTAL" || c.modoExpresion === "POR_DOSIS" || c.modoExpresion === "CONCENTRACION";
    if (requiereCantidad) {
      if (c.cantidad === null || dec(c.cantidad).lessThanOrEqualTo(0)) {
        fail("V6", `componente ${c.drogaId} (${c.modoExpresion}) requires cantidad > 0`);
      }
    } else if (c.cantidad !== null) {
      fail("V7", `componente ${c.drogaId} (${c.modoExpresion}) must have cantidad = null`);
    }
  }

  // V2
  const csp = ordenados.filter((c) => c.modoExpresion === "CSP");
  if (csp.length > 1) {
    fail("V2", `more than one CSP component (${csp.length})`);
  }

  const esCapsular = FORMAS_CAPSULARES.has(item.formaFarmaceutica);

  // V4 -- only applies to non-capsular forms.
  if (csp.length === 1 && !esCapsular && (item.cantidadTotal === null || item.unidadTotal === null)) {
    fail("V4", "CSP present on a non-capsular form requires cantidadTotal and unidadTotal");
  }

  // V10 / V11: concentration requires a non-capsular forma with total in masa or volumen.
  for (const c of ordenados) {
    if (c.modoExpresion !== "CONCENTRACION") continue;
    const total = item.cantidadTotal === null || esCapsular ? null : item.unidadTotal;
    const problema = problemaConcentracion(c.unidadMedida, c.unidadReferencia ?? null, total);
    if (problema === "SIN_TOTAL" || problema === "TOTAL_SIN_MAGNITUD") {
      fail("V10", `CONCENTRACION component ${c.drogaId} requires a non-capsular forma with a total in masa or volumen`);
    }
    if (problema) {
      fail("V11", `CONCENTRACION component ${c.drogaId}: ${problema}`);
    }
  }

  // R1 / R2 / R9 / R10: theoretical quantity (in base unit) for TOTAL / POR_DOSIS / CONCENTRACION components.
  const teoricaPorComponente = new Map<ComponenteInput, Decimal>();
  const prescripcionPorComponente = new Map<ComponenteInput, string>();
  for (const c of ordenados) {
    if (c.modoExpresion === "CONCENTRACION") {
      const referencia = c.unidadReferencia ?? null;
      const totalEnBase = aBase(dec(item.cantidadTotal!), item.unidadTotal!);
      teoricaPorComponente.set(c, cantidadDesdeConcentracion(c.cantidad!, c.unidadMedida, referencia, totalEnBase));
      const literal = textoConcentracion(dec(c.cantidad!), c.unidadMedida.simbolo ?? "", referencia ? (referencia.simbolo ?? "") : null);
      prescripcionPorComponente.set(c, `${literal} × ${dec(item.cantidadTotal!).toString()} ${item.unidadTotal!.simbolo ?? ""}`.trimEnd());
    } else if (c.modoExpresion === "TOTAL") {
      teoricaPorComponente.set(c, aBase(dec(c.cantidad!), c.unidadMedida));
    } else if (c.modoExpresion === "POR_DOSIS") {
      const enUnidadPropia = dec(c.cantidad!).times(fraccion).times(item.cantidadUnidades);
      teoricaPorComponente.set(c, aBase(enUnidadPropia, c.unidadMedida));
    }
  }

  const excesoPct = dec(parametros.excesoPesadaPorcentaje);

  const lineas: LineaPesajeCalculada[] = [];

  for (const [orden, c] of ordenados.entries()) {
    const unidadBaseComponente = unidadesBase[c.unidadMedida.tipoMagnitud];

    if (c.modoExpresion === "CS") {
      // R6: always manual, never part of R3's subtraction/magnitude check.
      lineas.push(calcularLineaManual(c, orden, unidadBaseComponente, excesoPct));
      continue;
    }

    if (c.modoExpresion === "TOTAL" || c.modoExpresion === "POR_DOSIS" || c.modoExpresion === "CONCENTRACION") {
      const teorica = teoricaPorComponente.get(c)!;
      lineas.push(calcularLineaNoManual(c, orden, teorica, excesoPct, unidadBaseComponente, prescripcionPorComponente.get(c) ?? null));
      continue;
    }

    if (esCapsular) {
      // R5: capsules/tablets always complete the excipient by volume when preparing.
      lineas.push(calcularLineaManual(c, orden, unidadBaseComponente, excesoPct));
      continue;
    }

    // R3 / R4 -- V4 above guarantees unidadTotal/cantidadTotal are set here.
    const magnitudTotal = item.unidadTotal!.tipoMagnitud;
    // R3's clarification: CS components are excluded from both the
    // subtraction and the "same magnitude" check.
    const otros = ordenados.filter((o) => o !== c && o.modoExpresion !== "CS");
    const magnitudesDistintas = otros.some((o) => o.unidadMedida.tipoMagnitud !== magnitudTotal);

    if (magnitudesDistintas) {
      // R4: mixed magnitudes -> always manual.
      lineas.push(calcularLineaManual(c, orden, unidadesBase[c.unidadMedida.tipoMagnitud], excesoPct));
      continue;
    }

    let sumaOtros = dec(0);
    for (const o of otros) {
      const t = teoricaPorComponente.get(o);
      if (t) sumaOtros = sumaOtros.plus(t);
    }

    const totalEnBase = aBase(dec(item.cantidadTotal!), item.unidadTotal!);
    const teoricaCsp = totalEnBase.minus(sumaOtros);

    // V5
    if (teoricaCsp.lessThanOrEqualTo(0)) {
      fail("V5", `CSP result is <= 0 (total ${totalEnBase.toString()}, components sum ${sumaOtros.toString()})`);
    }

    lineas.push(calcularLineaNoManual(c, orden, teoricaCsp, excesoPct, unidadesBase[magnitudTotal]));
  }

  return lineas;
}
