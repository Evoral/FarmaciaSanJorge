/**
 * Cost basis (openspec/specs/costos-proveedor/spec.md, R25-R29, R31, R7a):
 * - Each non-manual línea is costed at its whole required physical quantity (first eligible lot's potencia / U.I./g)
 *   x costo de proveedor (or fórmula components, openspec/changes/lotes-elaborados, R38); without either,
 *   `drogasSinPrecio` is populated and callers must refuse the price.
 * - Partidas only determine physical quantity and informational `faltante` (no reservation/locking, INV-R02).
 * - Manual-enrase and incompatible-magnitud líneas contribute 0 and set `esParcial`.
 * - Tramo margin and precio mínimo apply to `costoInsumosConIva`; both net and with-IVA totals are stored.
 */
import { Decimal, dec } from "@/shared/decimal";
import { convertirCantidad, mismaMagnitud, type UnidadDeConversion } from "@/shared/decimal/convertir-unidad";
import { ordenarParaConsumo } from "@/modules/stock/domain/reparto";
import type { PartidaDisponible } from "@/modules/stock/domain/reparto";
import { factorDePartida, fisicoParaActivo, proponerRepartoActivo } from "@/modules/preparaciones/domain/potencia";
import { calcularPrecioFinal } from "./regla-precio";
import type { ReglasPrecio } from "./regla-precio";

/** `costoUnitario` is unused for pricing (R27); only stock and potency/activity matter. */
export interface PartidaCosteo extends PartidaDisponible {
  costoUnitario: Decimal | string;
  /** Declared activity (U.I./g), `null` for gram lots. */
  actividadDeclarada?: string | null;
  /** Declared purity in percent, `null` = 100 %; above 100 an extract ratio (300 = 3:1). */
  potenciaDeclarada?: string | null;
}

type PartidaParaCosteo = PartidaDisponible & { actividadDeclarada?: string | null; potenciaDeclarada?: string | null };

export interface LineaCosteoInput {
  drogaId: string;
  drogaNombre: string;
  unidadSimbolo: string;
  /** In `unidad` (the línea's unit). `null` when `esEnraseManual` (openspec/specs/ficha-tecnica/spec.md). */
  cantidadAPesar: Decimal | string | null;
  /** The línea's unit (its magnitud's base unit, `unidadSimbolo`). */
  unidad: UnidadDeConversion;
  /** The droga's unidad base: the unit of its partidas' `cantidadDisponible` and `costoUnitario` (per unit). */
  unidadStock: UnidadDeConversion;
  esEnraseManual: boolean;
  orden: number;
  /** Chosen costo de proveedor (R26), or `null` when absent (-> no price, R27). */
  costoProveedor?: CostoProveedorCosteo | null;
  /** R38: without `costoProveedor`, the cost from the droga's fórmula (every component with a costo de proveedor). */
  costoFormula?: CostoFormulaCosteo | null;
  /** R27: the droga has a fórmula but these components have no costo de proveedor -- named instead of the droga. */
  componentesSinCosto?: readonly string[];
}

/** R38: cost from the droga's fórmula components (per the droga's unidad base), stored in the snapshot. */
export interface CostoFormulaCosteo {
  /** The fórmula's quantity of the product (the droga's unidad base) the components are for. */
  cantidadReferencia: string;
  costoUnitario: string;
  costoUnitarioConIva: string;
  componentes: { drogaNombre: string; cantidad: string; unidadSimbolo: string; proveedorNombre: string; costoUnitarioConIva: string }[];
}

/**
 * R32: snapshot of the supplier cost; `costoUnitario` is per the droga's unidad base, while
 * `precioInformado`/`unidadPrecioSimbolo` are for display.
 */
export interface CostoProveedorCosteo {
  costoProveedorId: string;
  proveedorId: string;
  proveedorNombre: string;
  precioInformado: string;
  unidadPrecioSimbolo: string;
  costoUnitario: string;
  /** R7a: `costoUnitarioConIva` is used for pricing; absent in legacy snapshots priced without IVA. */
  alicuotaIva?: string;
  precioInformadoConIva?: string;
  costoUnitarioConIva?: string;
  /** `YYYY-MM-DD`. */
  fechaPrecio: string;
}

/** `PARTIDAS` only exists in legacy snapshots; new calculations use `PROVEEDOR` (R25) or `FORMULA` (R38). */
export type FuenteCosto = "PROVEEDOR" | "FORMULA" | "PARTIDAS";

export interface PartidaUsadaDetalle {
  partidaId: string;
  /** In the droga's unidad base (same unit as `costoUnitario`). */
  cantidad: string;
  costoUnitario: string;
  subtotal: string;
}

export interface LineaCotizacionDetalle {
  orden: number;
  drogaId: string;
  drogaNombre: string;
  unidadSimbolo: string;
  esEnraseManual: boolean;
  /** In the línea's unit (`unidadSimbolo`). */
  cantidadRequerida: string | null;
  /** Always empty for a `PROVEEDOR` línea (its cost does not come from partidas). */
  partidas: PartidaUsadaDetalle[];
  /** Net of IVA. */
  subtotal: string;
  /** R7a: absent in legacy snapshots priced without IVA. */
  alicuotaIva?: string;
  subtotalConIva?: string;
  /** In the línea's unit. Informational ("not enough stock", R28); in legacy `PARTIDAS` snapshots it meant uncostable (`esIncompleta`). */
  faltante: string | null;
  /** Absent in legacy snapshots; readers default it to `PARTIDAS` (R32, `leerDetalleCotizacion`). */
  fuente?: FuenteCosto;
  costoProveedor?: CostoProveedorCosteo;
  costoFormula?: CostoFormulaCosteo;
}

export interface CotizacionDetalle {
  lineas: LineaCotizacionDetalle[];
}

export interface LineaCotizacionLeida extends Omit<LineaCotizacionDetalle, "fuente" | "costoProveedor" | "costoFormula"> {
  fuente: FuenteCosto;
  /** `false` for legacy snapshots without `fuente` (defaulted to `PARTIDAS`). */
  fuenteRegistrada: boolean;
  costoProveedor: CostoProveedorCosteo | null;
  costoFormula: CostoFormulaCosteo | null;
}

export interface CotizacionDetalleLeido {
  lineas: LineaCotizacionLeida[];
}

/** R32: normalizes legacy snapshots (missing `fuente` defaults to `PARTIDAS` with `fuenteRegistrada: false`). */
export function leerDetalleCotizacion(detalle: CotizacionDetalle): CotizacionDetalleLeido {
  return {
    lineas: detalle.lineas.map((l) => ({
      ...l,
      fuente: l.fuente ?? "PARTIDAS",
      fuenteRegistrada: l.fuente !== undefined,
      costoProveedor: l.fuente === "PROVEEDOR" ? (l.costoProveedor ?? null) : null,
      costoFormula: l.fuente === "FORMULA" ? (l.costoFormula ?? null) : null,
    })),
  };
}

export interface CostoCalculado {
  /** Net of IVA. */
  costoInsumos: Decimal;
  /** R7a: base used for tramo + precio mínimo calculation. */
  costoInsumosConIva: Decimal;
  esParcial: boolean;
  /** Always `false` for new calculations (R27); kept for legacy snapshots. */
  esIncompleta: boolean;
  /** Non-empty means the item has NO price (R27): callers must refuse it and never expose `precioFinal`. */
  drogasSinPrecio: string[];
  detalle: CotizacionDetalle;
}

export interface CotizacionCalculada extends CostoCalculado {
  margenAplicado: Decimal;
  tramoAplicado: number;
  precioMinimoAplicado: boolean;
  precioFinal: Decimal;
}

export function mensajeSinCostoProveedor(drogasSinPrecio: readonly string[]): string {
  const lista = drogasSinPrecio.join(", ");
  return drogasSinPrecio.length === 1
    ? `No se puede dar el precio: ${lista} no tiene precio cargado en costos de proveedor.`
    : `No se puede dar el precio: ${lista} no tienen precio cargado en costos de proveedor.`;
}

/** Simulated partida consumption in the droga's unidad base. */
interface ConsumoSimulado {
  drogaId: string;
  partidaId: string;
  cantidad: string;
}

function costearLinea(
  linea: LineaCosteoInput,
  partidas: readonly PartidaParaCosteo[],
  jornadaActual: string,
): { detalle: LineaCotizacionDetalle; sinPrecio: boolean; consumo: { partidaId: string; cantidad: string }[] } {
  const requerida = dec(linea.cantidadAPesar as Decimal | string);

  let requeridaStock: Decimal;
  let faltante: Decimal;
  let consumo: { partidaId: string; cantidad: string }[] = [];

  if (linea.unidad.tipoMagnitud === "ACTIVIDAD") {
    // UI9: cost through the first U.I. partida in FEFO order; without one, sinPrecio (R27) and faltante in U.I.
    const uiPartidas = ordenarParaConsumo(
      partidas.filter((p) => p.actividadDeclarada !== null && p.actividadDeclarada !== undefined),
      jornadaActual,
    );
    if (uiPartidas.length === 0) {
      return {
        sinPrecio: true,
        consumo: [],
        detalle: {
          orden: linea.orden,
          drogaId: linea.drogaId,
          drogaNombre: linea.drogaNombre,
          unidadSimbolo: linea.unidadSimbolo,
          esEnraseManual: false,
          cantidadRequerida: requerida.toString(),
          partidas: [],
          faltante: requerida.toFixed(),
          subtotal: "0",
        },
      };
    }
    const primera = uiPartidas[0]!;
    requeridaStock = fisicoParaActivo(
      requerida,
      { tipo: "ACTIVIDAD", uiPorGramo: primera.actividadDeclarada! },
      linea.unidadStock,
    );
    const conPotencia = uiPartidas.map((p) => ({ ...p, potenciaDeclarada: p.potenciaDeclarada ?? null }));
    const repartoUi = proponerRepartoActivo(conPotencia, requerida, jornadaActual, linea.unidadStock);
    if (repartoUi.ok) {
      faltante = dec(0);
      consumo = repartoUi.lineas.map((l) => ({ partidaId: l.partidaId, cantidad: l.cantidad.toString() }));
    } else {
      faltante = repartoUi.faltante;
      const cubierto = requerida.minus(faltante);
      if (cubierto.greaterThan(0)) {
        const parcial = proponerRepartoActivo(conPotencia, cubierto, jornadaActual, linea.unidadStock);
        if (parcial.ok) {
          consumo = parcial.lineas.map((l) => ({ partidaId: l.partidaId, cantidad: l.cantidad.toString() }));
        }
      }
    }
  } else {
    // Non-ACTIVIDAD lines only draw from non-U.I. lots (UI6). Physical quantity follows the first lot in consumption order (e.g. 3:1 extract).
    const partidasNoUi = partidas
      .filter((p) => p.actividadDeclarada === null || p.actividadDeclarada === undefined)
      .map((p) => ({ ...p, potenciaDeclarada: p.potenciaDeclarada ?? null }));
    const requeridaActivo = convertirCantidad(requerida, linea.unidad, linea.unidadStock);
    const primera = ordenarParaConsumo(partidasNoUi, jornadaActual)[0];
    requeridaStock = primera ? fisicoParaActivo(requeridaActivo, factorDePartida(primera)) : requeridaActivo;
    faltante = dec(0);

    if (requeridaActivo.greaterThan(0)) {
      const reparto = proponerRepartoActivo(partidasNoUi, requeridaActivo, jornadaActual);
      if (reparto.ok) {
        consumo = reparto.lineas.map((l) => ({ partidaId: l.partidaId, cantidad: l.cantidad.toString() }));
      } else {
        faltante = convertirCantidad(reparto.faltante, linea.unidadStock, linea.unidad);
        const cubierto = requeridaActivo.minus(reparto.faltante);
        if (cubierto.greaterThan(0)) {
          const parcial = proponerRepartoActivo(partidasNoUi, cubierto, jornadaActual);
          if (parcial.ok) {
            consumo = parcial.lineas.map((l) => ({ partidaId: l.partidaId, cantidad: l.cantidad.toString() }));
          }
        }
      }
    }
  }

  const base = {
    orden: linea.orden,
    drogaId: linea.drogaId,
    drogaNombre: linea.drogaNombre,
    unidadSimbolo: linea.unidadSimbolo,
    esEnraseManual: false,
    cantidadRequerida: requerida.toString(),
    partidas: [],
    faltante: faltante.greaterThan(0) ? faltante.toFixed() : null,
  };

  const costoProveedor = linea.costoProveedor ?? null;
  const costoFormula = linea.costoFormula ?? null;
  if (!costoProveedor && costoFormula) {
    // R38: the fórmula's cost, with its components' own IVA (no single alícuota: `alicuotaIva` stays absent).
    return {
      sinPrecio: false,
      consumo,
      detalle: {
        ...base,
        subtotal: requeridaStock.times(dec(costoFormula.costoUnitario)).toString(),
        subtotalConIva: requeridaStock.times(dec(costoFormula.costoUnitarioConIva)).toString(),
        fuente: "FORMULA",
        costoFormula: { ...costoFormula, componentes: costoFormula.componentes.map((c) => ({ ...c })) },
      },
    };
  }
  if (!costoProveedor) {
    return { sinPrecio: true, consumo, detalle: { ...base, subtotal: "0" } };
  }

  const alicuotaIva = costoProveedor.alicuotaIva ?? "0";
  return {
    sinPrecio: false,
    consumo,
    detalle: {
      ...base,
      subtotal: requeridaStock.times(dec(costoProveedor.costoUnitario)).toString(),
      alicuotaIva: dec(alicuotaIva).toString(),
      subtotalConIva: requeridaStock.times(dec(costoProveedor.costoUnitarioConIva ?? costoProveedor.costoUnitario)).toString(),
      fuente: "PROVEEDOR",
      costoProveedor: { ...costoProveedor },
    },
  };
}

function costearItemSinPrecio(
  lineas: readonly LineaCosteoInput[],
  partidasPorDroga: (drogaId: string) => readonly PartidaDisponible[],
  jornadaActual: string,
): { costo: CostoCalculado; consumos: ConsumoSimulado[] } {
  let costoInsumos = new Decimal(0);
  let costoInsumosConIva = new Decimal(0);
  let esParcial = false;
  const drogasSinPrecio: string[] = [];
  const detalleLineas: LineaCotizacionDetalle[] = [];
  const consumos: ConsumoSimulado[] = [];

  for (const linea of [...lineas].sort((a, b) => a.orden - b.orden)) {
    if (linea.esEnraseManual) {
      esParcial = true;
      detalleLineas.push({
        orden: linea.orden,
        drogaId: linea.drogaId,
        drogaNombre: linea.drogaNombre,
        unidadSimbolo: linea.unidadSimbolo,
        esEnraseManual: true,
        cantidadRequerida: null,
        partidas: [],
        subtotal: "0",
        faltante: null,
        fuente: "PARTIDAS",
      });
      continue;
    }

    if (linea.unidad.tipoMagnitud !== "ACTIVIDAD" && !mismaMagnitud(linea.unidad, linea.unidadStock)) {
      // Not convertible into the droga's unidad base (no density conversion): not costed, like a manual línea.
      esParcial = true;
      detalleLineas.push({
        orden: linea.orden,
        drogaId: linea.drogaId,
        drogaNombre: linea.drogaNombre,
        unidadSimbolo: linea.unidadSimbolo,
        esEnraseManual: false,
        cantidadRequerida: linea.cantidadAPesar === null ? null : dec(linea.cantidadAPesar).toString(),
        partidas: [],
        subtotal: "0",
        faltante: null,
        fuente: "PARTIDAS",
      });
      continue;
    }

    const { detalle, sinPrecio, consumo } = costearLinea(linea, partidasPorDroga(linea.drogaId), jornadaActual);
    costoInsumos = costoInsumos.plus(dec(detalle.subtotal));
    costoInsumosConIva = costoInsumosConIva.plus(dec(detalle.subtotalConIva ?? detalle.subtotal));
    if (sinPrecio) {
      const nombres = linea.componentesSinCosto?.length ? linea.componentesSinCosto.map((c) => `${c} (componente de ${linea.drogaNombre})`) : [linea.drogaNombre];
      for (const nombre of nombres) if (!drogasSinPrecio.includes(nombre)) drogasSinPrecio.push(nombre);
    }
    detalleLineas.push(detalle);
    for (const usada of consumo) consumos.push({ drogaId: linea.drogaId, partidaId: usada.partidaId, cantidad: usada.cantidad });
  }

  return {
    consumos,
    costo: {
      costoInsumos,
      costoInsumosConIva,
      esParcial,
      esIncompleta: false,
      drogasSinPrecio,
      detalle: { lineas: detalleLineas },
    },
  };
}

function aplicarReglaPrecio(costo: CostoCalculado, reglas: ReglasPrecio): CotizacionCalculada {
  const precio = calcularPrecioFinal(costo.costoInsumosConIva, reglas);
  return {
    ...costo,
    margenAplicado: precio.margenAplicado,
    tramoAplicado: precio.tramoAplicado,
    precioMinimoAplicado: precio.precioMinimoAplicado,
    precioFinal: precio.precioFinal,
  };
}

/**
 * Prices one item's latest ficha líneas. `partidasPorDroga` may include ineligible lots (filtered here);
 * `jornadaActual` must come from `fsj.jornada_actual` (never `new Date()`, INV-PL-002).
 */
export function calcularCotizacion(
  lineas: readonly LineaCosteoInput[],
  partidasPorDroga: (drogaId: string) => readonly PartidaDisponible[],
  jornadaActual: string,
  reglas: ReglasPrecio,
): CotizacionCalculada {
  return aplicarReglaPrecio(costearItemSinPrecio(lineas, partidasPorDroga, jornadaActual).costo, reglas);
}

/** Synthetic `fechaApertura` so a lot opened by an earlier item is treated as most-recently-opened for later items. */
const APERTURA_SIMULADA = "9999-12-31T23:59:59.999Z";

function simularItemsAcumulados(
  items: readonly (readonly LineaCosteoInput[])[],
  partidasPorDroga: (drogaId: string) => readonly PartidaDisponible[],
  jornadaActual: string,
): CostoCalculado[] {
  const saldos = new Map<string, PartidaDisponible[]>();
  const partidasDe = (drogaId: string): PartidaDisponible[] => {
    let partidas = saldos.get(drogaId);
    if (!partidas) {
      partidas = partidasPorDroga(drogaId).map((p) => ({ ...p }));
      saldos.set(drogaId, partidas);
    }
    return partidas;
  };

  return items.map((lineas) => {
    const { costo, consumos } = costearItemSinPrecio(lineas, partidasDe, jornadaActual);
    for (const consumo of consumos) {
      const partida = partidasDe(consumo.drogaId).find((p) => p.id === consumo.partidaId);
      if (!partida) continue;
      partida.cantidadDisponible = dec(partida.cantidadDisponible).minus(dec(consumo.cantidad)).toString();
      if (partida.fechaApertura === null) partida.fechaApertura = APERTURA_SIMULADA;
    }
    return costo;
  });
}

export function calcularCostosAcumulados(
  items: readonly (readonly LineaCosteoInput[])[],
  partidasPorDroga: (drogaId: string) => readonly PartidaDisponible[],
  jornadaActual: string,
): CostoCalculado[] {
  return simularItemsAcumulados(items, partidasPorDroga, jornadaActual);
}

/**
 * Costs a receta's items sequentially against shared simulated stock (openspec/specs/presupuesto-receta/spec.md)
 * so faltantes reflect cumulative demand, while still pricing each item independently (tramo + floor per item).
 */
export function calcularCotizacionesAcumuladas(
  items: readonly (readonly LineaCosteoInput[])[],
  partidasPorDroga: (drogaId: string) => readonly PartidaDisponible[],
  jornadaActual: string,
  reglas: ReglasPrecio,
): CotizacionCalculada[] {
  return simularItemsAcumulados(items, partidasPorDroga, jornadaActual).map((costo) => aplicarReglaPrecio(costo, reglas));
}
