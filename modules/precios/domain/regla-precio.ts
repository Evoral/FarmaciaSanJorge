/**
 * Pure rules for `regla_precio` (openspec/specs/reglas-precio/spec.md):
 *   precioFinal = max(costo * (1 + margenTramo / 100), precioMinimo)
 * - Each item is priced on its own `costo`. Tramo markup applies to the WHOLE cost (not progressive),
 *   so price drops across boundaries are intentional.
 * - `precioMinimo` is compared against the tramo price (cost 0 falls back to the floor).
 */
import { Decimal, dec } from "@/shared/decimal";

export interface TramoMargen {
  /** Inclusive upper bound; `null` only on the last tramo (no upper limit). */
  costoHasta: Decimal | string | null;
  margen: Decimal | string;
}

export interface ReglasPrecio {
  /** Floor for every preparación's price. 0 = no floor. */
  precioMinimo: Decimal | string;
  tramos: readonly TramoMargen[];
}

export interface ProblemaReglaPrecio {
  campo: "precioMinimo" | "tramos" | "costoHasta" | "margen";
  indiceTramo?: number;
  mensaje: string;
}

export function esMargenValido(margen: Decimal | string): boolean {
  return dec(margen).greaterThanOrEqualTo(0);
}

/** Enforcing strictly increasing `costoHasta` and a single `null` tail prevents overlaps/gaps (mirrored by DB INV-PR-002). */
export function validarReglasPrecio(reglas: ReglasPrecio): ProblemaReglaPrecio[] {
  const problemas: ProblemaReglaPrecio[] = [];

  if (dec(reglas.precioMinimo).lessThan(0)) {
    problemas.push({ campo: "precioMinimo", mensaje: "El precio mínimo debe ser mayor o igual a 0." });
  }

  if (reglas.tramos.length === 0) {
    problemas.push({ campo: "tramos", mensaje: "Cargá al menos un tramo de margen." });
    return problemas;
  }

  const ultimo = reglas.tramos.length - 1;
  let anterior: Decimal | null = null;
  reglas.tramos.forEach((tramo, i) => {
    if (!esMargenValido(tramo.margen)) {
      problemas.push({ campo: "margen", indiceTramo: i, mensaje: "El margen debe ser mayor o igual a 0." });
    }

    if (tramo.costoHasta === null) {
      if (i !== ultimo) {
        problemas.push({ campo: "costoHasta", indiceTramo: i, mensaje: "Solo el último tramo puede quedar sin tope: indicá el costo hasta el que aplica." });
      }
      return;
    }

    const hasta = dec(tramo.costoHasta);
    if (i === ultimo) {
      problemas.push({ campo: "costoHasta", indiceTramo: i, mensaje: "El último tramo no lleva tope: cubre cualquier costo mayor al del tramo anterior." });
    } else if (hasta.lessThanOrEqualTo(0)) {
      problemas.push({ campo: "costoHasta", indiceTramo: i, mensaje: "El costo hasta debe ser mayor que 0." });
    } else if (anterior !== null && hasta.lessThanOrEqualTo(anterior)) {
      problemas.push({ campo: "costoHasta", indiceTramo: i, mensaje: "El costo hasta debe ser mayor que el del tramo anterior (los tramos no pueden superponerse)." });
    }
    anterior = hasta;
  });

  return problemas;
}

export interface PrecioCalculado {
  precioFinal: Decimal;
  margenAplicado: Decimal;
  tramoAplicado: number;
  precioMinimoAplicado: boolean;
}

export function indiceTramoParaCosto(costo: Decimal | string, tramos: readonly TramoMargen[]): number {
  const valor = dec(costo);
  const indice = tramos.findIndex((t) => t.costoHasta === null || valor.lessThanOrEqualTo(dec(t.costoHasta)));
  if (indice === -1) {
    throw new Error(`indiceTramoParaCosto: no tramo covers cost ${valor.toString()} -- the rule set is invalid (the last tramo must have costoHasta = null; see validarReglasPrecio).`);
  }
  return indice;
}

export function calcularPrecioFinal(costoInsumos: Decimal | string, reglas: ReglasPrecio): PrecioCalculado {
  const costo = dec(costoInsumos);
  const tramoAplicado = indiceTramoParaCosto(costo, reglas.tramos);
  const margenAplicado = dec(reglas.tramos[tramoAplicado]!.margen);
  const precioTramo = costo.times(margenAplicado.dividedBy(100).plus(1));
  const precioMinimo = dec(reglas.precioMinimo);
  const precioMinimoAplicado = precioTramo.lessThan(precioMinimo);
  return {
    precioFinal: precioMinimoAplicado ? precioMinimo : precioTramo,
    margenAplicado,
    tramoAplicado,
    precioMinimoAplicado,
  };
}

/** One-line Spanish summary for the audit trail (avoids raw JSON for nested tramos). */
export function describirTramos(tramos: readonly TramoMargen[]): string {
  return tramos
    .map((tramo, i) => {
      const anterior = i > 0 ? tramos[i - 1]!.costoHasta : null;
      const rango =
        tramo.costoHasta !== null ? `hasta ${dec(tramo.costoHasta).toString()}` : anterior !== null ? `más de ${dec(anterior).toString()}` : "cualquier costo";
      return `${rango}: +${dec(tramo.margen).toString()}%`;
    })
    .join("; ");
}

export interface PlanVersionadoReglaPrecio {
  debeCerrarActual: boolean;
}

export function planVersionarReglaPrecio(existeReglaAbierta: boolean): PlanVersionadoReglaPrecio {
  return { debeCerrarActual: existeReglaAbierta };
}
