/** Live price preview for a receta draft (openspec/specs/presupuesto-receta/spec.md). Pure, no I/O. */
import { Decimal, dec, isPositive } from "@/shared/decimal";
import { mensajeSinCostoProveedor, type CostoCalculado, type CotizacionCalculada, type FuenteCosto } from "@/modules/precios/domain/calcular-cotizacion";
import { numeroONull } from "@/shared/decimal/numero-ingresado";

/** Receta-wide shortage across cumulatively costed items; informational only, never blocks. */
export interface FaltanteStockReceta {
  drogaNombre: string;
  requerida: string;
  disponible: string;
  unidadSimbolo: string;
  mensaje: string;
}

export const MENSAJE_SIN_REGLA_PRECIO = "No hay regla de precios configurada. Pedile a un administrador que configure las reglas de precio para ver el precio.";

export interface FaltanteStock {
  drogaNombre: string;
  cantidad: string;
  unidadSimbolo: string;
}

/** Cost source for a line (openspec/specs/costos-proveedor/spec.md). */
export interface FuenteCostoLinea {
  drogaNombre: string;
  fuente: FuenteCosto;
  proveedorNombre?: string;
}

export type PresupuestoItem =
  | {
      indice: number;
      ok: true;
      /** Omitted without `cotizaciones.calcular` or a configured regla de precio. */
      precioFinal?: string;
      /** Cost with IVA (pricing base); omitted and never sent to the browser without `cotizaciones.costo.ver`. */
      costoConIva?: string;
      /** Completed at preparation time (manual enrase), so priced without it. */
      esParcial: boolean;
      enraseManual: string[];
      esIncompleta: boolean;
      /** Informational when costed from a proveedor; actual shortage when costed from partidas. */
      faltantes: FaltanteStock[];
      /** Present only when at least one line is costed from PROVEEDOR or FORMULA (omitted when all from PARTIDAS). */
      fuentes?: FuenteCostoLinea[];
    }
  | { indice: number; ok: false; mensaje: string };

export type Presupuesto =
  | {
      ok: true;
      total?: string;
      totalCostoConIva?: string;
      /** True when `cotizaciones.costo.ver` is active and no regla de precio is configured. */
      sinReglaPrecio?: boolean;
      totalCompleto: boolean;
      items: PresupuestoItem[];
      faltantesReceta: FaltanteStockReceta[];
    }
  | { ok: false; mensaje: string };

export interface OpcionesPresupuesto {
  incluirPrecio: boolean;
  incluirCosto: boolean;
}

export function presupuestoItemDesdeCotizacion(
  indice: number,
  cotizacion: CostoCalculado | CotizacionCalculada,
  opciones: OpcionesPresupuesto = { incluirPrecio: true, incluirCosto: false },
): PresupuestoItem {
  if (cotizacion.drogasSinPrecio.length > 0) return { indice, ok: false, mensaje: mensajeSinCostoProveedor(cotizacion.drogasSinPrecio) };
  const lineas = cotizacion.detalle.lineas;
  const hayProveedor = lineas.some((l) => l.fuente === "PROVEEDOR" || l.fuente === "FORMULA");
  // Exclude enrase manual and unconvertible units (only really costed lines).
  const fuentes: FuenteCostoLinea[] = lineas
    .filter((l) => !l.esEnraseManual && (l.fuente === "PROVEEDOR" || l.fuente === "FORMULA" || l.partidas.length > 0 || l.faltante !== null))
    .map((l): FuenteCostoLinea => {
      if (l.fuente === "PROVEEDOR") return { drogaNombre: l.drogaNombre, fuente: "PROVEEDOR", proveedorNombre: l.costoProveedor?.proveedorNombre };
      if (l.fuente === "FORMULA") return { drogaNombre: l.drogaNombre, fuente: "FORMULA" };
      return { drogaNombre: l.drogaNombre, fuente: "PARTIDAS" };
    });
  return {
    indice,
    ok: true,
    ...(opciones.incluirPrecio && "precioFinal" in cotizacion ? { precioFinal: cotizacion.precioFinal.toString() } : {}),
    ...(opciones.incluirCosto ? { costoConIva: cotizacion.costoInsumosConIva.toString() } : {}),
    esParcial: cotizacion.esParcial,
    enraseManual: lineas.filter((l) => l.esEnraseManual).map((l) => l.drogaNombre),
    esIncompleta: cotizacion.esIncompleta,
    faltantes: lineas
      .filter((l) => l.faltante !== null)
      .map((l) => ({ drogaNombre: l.drogaNombre, cantidad: l.faltante!, unidadSimbolo: l.unidadSimbolo })),
    ...(hayProveedor ? { fuentes } : {}),
  };
}

export function armarPresupuesto(
  items: PresupuestoItem[],
  faltantesReceta: FaltanteStockReceta[] = [],
  opciones: { incluirPrecio?: boolean; incluirCosto?: boolean; sinReglaPrecio?: boolean } = {},
): Presupuesto {
  const incluirPrecio = (opciones.incluirPrecio ?? items.some((i) => i.ok && i.precioFinal !== undefined)) && !opciones.sinReglaPrecio;
  const incluirCosto = opciones.incluirCosto ?? items.some((i) => i.ok && i.costoConIva !== undefined);
  const total = incluirPrecio
    ? items.reduce((suma, item) => (item.ok && item.precioFinal !== undefined ? suma.plus(dec(item.precioFinal)) : suma), new Decimal(0)).toString()
    : undefined;
  const totalCostoConIva = incluirCosto
    ? items.reduce((suma, item) => (item.ok && item.costoConIva !== undefined ? suma.plus(dec(item.costoConIva)) : suma), new Decimal(0)).toString()
    : undefined;
  return {
    ok: true,
    ...(total !== undefined ? { total } : {}),
    ...(totalCostoConIva !== undefined ? { totalCostoConIva } : {}),
    ...(opciones.sinReglaPrecio ? { sinReglaPrecio: true } : {}),
    totalCompleto: items.every((i) => i.ok),
    items,
    faltantesReceta,
  };
}

/** es-AR with up to 3 decimals and no trailing zeros so "3,000 g" does not read as three thousand. */
function cantidadEsAr(valor: Decimal): string {
  const [entero, fraccion = ""] = valor.toDecimalPlaces(3).toFixed().split(".");
  const miles = entero!.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return fraccion ? `${miles},${fraccion}` : miles;
}

/** With cumulative costing, sum of item faltantes equals receta shortage, so available = required - shortage. */
export function faltantesDeReceta(cotizaciones: readonly Pick<CostoCalculado, "detalle">[]): FaltanteStockReceta[] {
  const porDroga = new Map<string, { drogaNombre: string; unidadSimbolo: string; requerida: Decimal; faltante: Decimal }>();
  for (const cotizacion of cotizaciones) {
    for (const linea of cotizacion.detalle.lineas) {
      if (linea.esEnraseManual || linea.cantidadRequerida === null) continue;
      const acumulado = porDroga.get(linea.drogaId) ?? { drogaNombre: linea.drogaNombre, unidadSimbolo: linea.unidadSimbolo, requerida: new Decimal(0), faltante: new Decimal(0) };
      acumulado.requerida = acumulado.requerida.plus(dec(linea.cantidadRequerida));
      if (linea.faltante !== null) acumulado.faltante = acumulado.faltante.plus(dec(linea.faltante));
      porDroga.set(linea.drogaId, acumulado);
    }
  }
  return [...porDroga.values()]
    .filter((d) => d.faltante.greaterThan(0))
    .map((d) => {
      const disponible = d.requerida.minus(d.faltante);
      return {
        drogaNombre: d.drogaNombre,
        requerida: d.requerida.toString(),
        disponible: disponible.toString(),
        unidadSimbolo: d.unidadSimbolo,
        mensaje: `Falta stock de ${d.drogaNombre} para toda la receta: se necesitan ${cantidadEsAr(d.requerida)} ${d.unidadSimbolo} y hay ${cantidadEsAr(disponible)} ${d.unidadSimbolo} disponibles.`,
      };
    });
}

export interface ComponentePresupuestable {
  drogaId: string;
  cantidad: string | null;
  unidadMedidaId: string;
  modoExpresion: "TOTAL" | "POR_DOSIS" | "CS" | "CSP" | "CONCENTRACION";
}

export interface ItemPresupuestable {
  cantidadUnidades: number;
  fraccionDosisPorUnidad: string;
  cantidadTotal: string | null;
  unidadTotalId: string | null;
  componentes: ComponentePresupuestable[];
}

/** Rejects ambiguous formatting like "1.500" until the user fixes it. */
function esDecimalPositivo(valor: string | null): boolean {
  const numero = numeroONull(valor);
  return numero !== null && isPositive(dec(numero));
}

/** Structural readiness only; V1-V9 rules are checked on the server per item. */
export function itemsListosParaPresupuesto(items: readonly ItemPresupuestable[]): boolean {
  return (
    items.length > 0 &&
    items.every(
      (item) =>
        Number.isInteger(item.cantidadUnidades) &&
        item.cantidadUnidades > 0 &&
        esDecimalPositivo(item.fraccionDosisPorUnidad) &&
        (item.cantidadTotal === null) === (item.unidadTotalId === null) &&
        (item.cantidadTotal === null || esDecimalPositivo(item.cantidadTotal)) &&
        item.componentes.length > 0 &&
        item.componentes.every(
          (c) =>
            c.drogaId.length > 0 &&
            c.unidadMedidaId.length > 0 &&
            (c.modoExpresion === "TOTAL" || c.modoExpresion === "POR_DOSIS" || c.modoExpresion === "CONCENTRACION"
              ? esDecimalPositivo(c.cantidad)
              : c.cantidad === null),
        ),
    )
  );
}
