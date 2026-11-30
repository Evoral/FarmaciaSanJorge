/** R38 (openspec/changes/lotes-elaborados, costos-proveedor delta): cost a droga from its fórmula's components when it has no usable costo de proveedor. */
import { Decimal, dec } from "@/shared/decimal";

export interface ComponenteACostear {
  drogaId: string;
  drogaNombre: string;
  cantidad: Decimal | string;
}

export interface CostoDeComponente {
  costoUnitario: Decimal | string;
  costoUnitarioConIva: Decimal | string;
}

export type CostoDesdeFormula =
  | { ok: true; costoUnitario: Decimal; costoUnitarioConIva: Decimal }
  | { ok: false; sinCosto: string[] };

export function costoDesdeFormula(
  formula: { cantidadReferencia: Decimal | string; componentes: readonly ComponenteACostear[] },
  costos: ReadonlyMap<string, CostoDeComponente>,
): CostoDesdeFormula {
  if (formula.componentes.length === 0) return { ok: false, sinCosto: [] };

  const sinCosto = formula.componentes.filter((c) => !costos.has(c.drogaId)).map((c) => c.drogaNombre);
  if (sinCosto.length > 0) return { ok: false, sinCosto };

  const referencia = dec(formula.cantidadReferencia);
  let total = dec(0);
  let totalConIva = dec(0);
  for (const c of formula.componentes) {
    const costo = costos.get(c.drogaId)!;
    total = total.plus(dec(c.cantidad).times(dec(costo.costoUnitario)));
    totalConIva = totalConIva.plus(dec(c.cantidad).times(dec(costo.costoUnitarioConIva)));
  }
  return { ok: true, costoUnitario: total.dividedBy(referencia), costoUnitarioConIva: totalConIva.dividedBy(referencia) };
}
