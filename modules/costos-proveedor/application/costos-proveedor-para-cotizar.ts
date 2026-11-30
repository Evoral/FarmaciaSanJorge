/**
 * Read-only cost lookup for quoting (openspec/specs/costos-proveedor/spec.md R25, R26, R34, R37).
 * Runs inside the caller's `tx` and never writes `costo_proveedor`; gated by the caller's cotización permiso, not `stock.valorizado.ver`.
 */
import type { Prisma } from "@/generated/prisma/client";
import { formulasDeDrogasEnTx } from "@/modules/drogas/application/formula-de-droga";
import { elegirCostoProveedor } from "../domain/costo-proveedor";
import { costoDesdeFormula } from "../domain/costo-desde-formula";
import { getCostosProveedorVigentesDeDrogas } from "../infrastructure/costo-proveedor-repository";

export interface CostoProveedorParaCotizar {
  costoProveedorId: string;
  proveedorId: string;
  proveedorNombre: string;
  precioInformado: string;
  unidadPrecioSimbolo: string;
  costoUnitario: string;
  alicuotaIva: string;
  precioInformadoConIva: string;
  costoUnitarioConIva: string;
  fechaPrecio: string;
}

export async function costosProveedorParaCotizar(
  tx: Prisma.TransactionClient,
  tenantId: string,
  drogaIds: readonly string[],
): Promise<Map<string, CostoProveedorParaCotizar>> {
  const candidatos = await getCostosProveedorVigentesDeDrogas(tx, tenantId, drogaIds);
  const porDroga = new Map<string, typeof candidatos>();
  for (const candidato of candidatos) {
    const grupo = porDroga.get(candidato.drogaId);
    if (grupo) grupo.push(candidato);
    else porDroga.set(candidato.drogaId, [candidato]);
  }

  const elegidos = new Map<string, CostoProveedorParaCotizar>();
  for (const [drogaId, grupo] of porDroga) {
    const elegido = elegirCostoProveedor(grupo);
    if (!elegido) continue;
    elegidos.set(drogaId, {
      costoProveedorId: elegido.id,
      proveedorId: elegido.proveedorId,
      proveedorNombre: elegido.proveedorNombre,
      precioInformado: elegido.precioInformado,
      unidadPrecioSimbolo: elegido.unidadPrecioSimbolo,
      costoUnitario: elegido.costoUnitario,
      alicuotaIva: elegido.alicuotaIva,
      precioInformadoConIva: elegido.precioInformadoConIva,
      costoUnitarioConIva: elegido.costoUnitarioConIva,
      fechaPrecio: elegido.fechaPrecio,
    });
  }
  return elegidos;
}

export interface CostoFormulaParaCotizar {
  cantidadReferencia: string;
  costoUnitario: string;
  costoUnitarioConIva: string;
  componentes: { drogaNombre: string; cantidad: string; unidadSimbolo: string; proveedorNombre: string; costoUnitarioConIva: string }[];
}

export interface CostosParaCotizar {
  proveedor: Map<string, CostoProveedorParaCotizar>;
  formula: Map<string, CostoFormulaParaCotizar>;
  componentesSinCosto: Map<string, string[]>;
}

/** R38: falls back to a droga's fórmula (one level only, INV-EL5: a component never has a fórmula) when it has no usable costo de proveedor. */
export async function costosParaCotizar(tx: Prisma.TransactionClient, tenantId: string, drogaIds: readonly string[]): Promise<CostosParaCotizar> {
  const proveedor = await costosProveedorParaCotizar(tx, tenantId, drogaIds);
  const formula = new Map<string, CostoFormulaParaCotizar>();
  const componentesSinCosto = new Map<string, string[]>();
  const sinCosto = drogaIds.filter((id) => !proveedor.has(id));
  if (sinCosto.length === 0) return { proveedor, formula, componentesSinCosto };

  const formulas = await formulasDeDrogasEnTx(tx, tenantId, sinCosto);
  if (formulas.size === 0) return { proveedor, formula, componentesSinCosto };
  const componenteIds = [...new Set([...formulas.values()].flatMap((f) => f.componentes.map((c) => c.drogaId)))];
  const costosComponentes = await costosProveedorParaCotizar(tx, tenantId, componenteIds);

  for (const [drogaId, f] of formulas) {
    const resultado = costoDesdeFormula(f, costosComponentes);
    if (!resultado.ok) {
      if (resultado.sinCosto.length > 0) componentesSinCosto.set(drogaId, resultado.sinCosto);
      continue;
    }
    formula.set(drogaId, {
      cantidadReferencia: f.cantidadReferencia,
      costoUnitario: resultado.costoUnitario.toString(),
      costoUnitarioConIva: resultado.costoUnitarioConIva.toString(),
      componentes: f.componentes.map((c) => {
        const costo = costosComponentes.get(c.drogaId)!;
        return { drogaNombre: c.drogaNombre, cantidad: c.cantidad, unidadSimbolo: c.unidadBaseSimbolo, proveedorNombre: costo.proveedorNombre, costoUnitarioConIva: costo.costoUnitarioConIva };
      }),
    });
  }
  return { proveedor, formula, componentesSinCosto };
}
