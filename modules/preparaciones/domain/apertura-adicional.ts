/**
 * Separated from ./preparacion.ts (which pulls server-only shared/errors) so the confirmation form can run it in the browser.
 */
import { Decimal } from "@/shared/decimal";
import type { UnidadDeConversion } from "@/shared/decimal/convertir-unidad";
import type { PartidaDisponible } from "@/modules/stock/domain/reparto";
import { activoDesdeFisico, factorDePartida } from "./potencia";

// INV-S18 (openspec/specs/libro-recetario-y-contralor/spec.md): proponerReparto drains open partidas first,
// so this only fires when the pharmacist overrides selection to open a new lot despite sufficient open balance.

export interface PartidaConEstadoApertura extends PartidaDisponible {
  elegida: boolean;
  /** Percent (`null` = 100%). When given, balances are compared in active terms. */
  potenciaDeclarada?: string | null;
  /** U.I./g (`null` = gram lot). */
  actividadDeclarada?: string | null;
  /** In-house elaborated lot (ELABORACION_PROPIA): outside INV-S18 on both sides (needs no motivo to open and its balance does not count toward open supplier balance). */
  elaborada?: boolean;
}

/**
 * True when opening a closed lot despite sufficient open vigente balance (requiring `motivoAperturaAdicional`).
 * Balances are compared in active terms when potencia or actividad are provided (omit for manual-enrase lines).
 */
export function requiereMotivoAperturaAdicional(
  partidas: readonly PartidaConEstadoApertura[],
  cantidadRequerida: Decimal,
  jornadaActual: string,
  unidadStock?: UnidadDeConversion,
): boolean {
  const vigentes = (p: PartidaConEstadoApertura) => p.fechaVencimiento === null || p.fechaVencimiento >= jornadaActual;

  const saldoAbiertasVigentes = partidas
    .filter((p) => !p.elaborada && p.fechaApertura !== null && vigentes(p))
    .reduce((acc, p) => acc.plus(activoDesdeFisico(p.cantidadDisponible, factorDePartida(p), unidadStock)), new Decimal(0));

  if (saldoAbiertasVigentes.lessThan(cantidadRequerida)) {
    return false;
  }

  return partidas.some((p) => p.elegida && !p.elaborada && p.fechaApertura === null);
}
