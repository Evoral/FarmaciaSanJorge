/**
 * Automatic split of one línea de pesaje (openspec/specs/reserva-stock-preparacion/spec.md R1):
 * abiertas first (oldest apertura), then FEFO via `ordenarParaConsumo` (never ingreso date).
 * All quantities are in the droga's unidad base (caller converts before/after).
 */
import { Decimal, dec } from "@/shared/decimal";
import type { UnidadDeConversion } from "@/shared/decimal/convertir-unidad";
import { proponerReparto } from "@/modules/stock/domain/reparto";
import { factorDePartida, potenciaEfectiva, proponerRepartoActivo, type PartidaConPotencia } from "./potencia";

export interface ParteDeReparto {
  partidaId: string;
  cantidad: Decimal;
  potenciaAplicada: Decimal | null;
  actividadAplicada: Decimal | null;
}

export type RepartoLinea =
  | { ok: true; partes: readonly ParteDeReparto[]; totalFisico: Decimal }
  | { ok: false; /** Droga's unidad base (or U.I. for ACTIVIDAD); active terms for non-manual lines. */ faltante: Decimal };

/** ACTIVIDAD lines only take U.I. partidas; other magnitudes only take non-U.I. partidas. */
export function esPartidaCompatibleConLinea(
  partida: Pick<PartidaConPotencia, "actividadDeclarada">,
  tipoMagnitudLinea: string,
): boolean {
  const esUi = partida.actividadDeclarada !== null && partida.actividadDeclarada !== undefined;
  return tipoMagnitudLinea === "ACTIVIDAD" ? esUi : !esUi;
}

export function partidasCompatiblesConLinea<T extends Pick<PartidaConPotencia, "actividadDeclarada">>(
  partidas: readonly T[],
  tipoMagnitudLinea: string,
): T[] {
  return partidas.filter((p) => esPartidaCompatibleConLinea(p, tipoMagnitudLinea));
}

export function repartirLinea(
  partidas: readonly PartidaConPotencia[],
  requerida: Decimal,
  jornada: string,
  esManual: boolean,
  unidadStock?: UnidadDeConversion,
): RepartoLinea {
  if (esManual) {
    const resultado = proponerReparto(partidas, requerida, jornada);
    if (!resultado.ok) return { ok: false, faltante: resultado.faltante };
    return {
      ok: true,
      partes: resultado.lineas.map((l) => ({
        partidaId: l.partidaId,
        cantidad: l.cantidad,
        potenciaAplicada: null,
        actividadAplicada: null,
      })),
      totalFisico: requerida,
    };
  }
  const resultado = proponerRepartoActivo(partidas, requerida, jornada, unidadStock);
  if (!resultado.ok) return { ok: false, faltante: resultado.faltante };
  return {
    ok: true,
    partes: resultado.lineas.map((l) => ({
      partidaId: l.partidaId,
      cantidad: l.cantidad,
      potenciaAplicada: l.potenciaAplicada,
      actividadAplicada: l.actividadAplicada,
    })),
    totalFisico: resultado.totalFisico,
  };
}

/** Drains physical `realStock` across `partidas` (abiertas first, then FEFO), preserving each lot's purity/activity for the libro and contralor (openspec/specs/pesada-real/spec.md). */
export function repartirPesadaReal(partidas: readonly PartidaConPotencia[], realStock: Decimal, jornada: string): RepartoLinea {
  const resultado = proponerReparto(partidas, realStock, jornada);
  if (!resultado.ok) return { ok: false, faltante: resultado.faltante };
  const factorDe = new Map(partidas.map((p) => [p.id, factorDePartida(p)]));
  return {
    ok: true,
    partes: resultado.lineas.map((l) => {
      const f = factorDe.get(l.partidaId);
      return {
        partidaId: l.partidaId,
        cantidad: l.cantidad,
        potenciaAplicada: f?.tipo === "PORCENTAJE" ? dec(f.valor) : null,
        actividadAplicada: f?.tipo === "ACTIVIDAD" ? dec(f.uiPorGramo) : null,
      };
    }),
    totalFisico: realStock,
  };
}

/** True when candidate partidas have differing purities/activities so the lab must choose which lot to weigh from (openspec/specs/reserva-stock-preparacion/spec.md R25). */
export function requiereElegirPartida(partidas: readonly PartidaConPotencia[], esManual: boolean): boolean {
  if (esManual) return false;
  const factores = new Set(
    partidas
      .filter((p) => dec(p.cantidadDisponible).greaterThan(0))
      .map((p) =>
        p.actividadDeclarada !== null && p.actividadDeclarada !== undefined
          ? `UI:${dec(p.actividadDeclarada).toString()}`
          : `P:${potenciaEfectiva(p.potenciaDeclarada).toString()}`,
      ),
  );
  return factores.size > 1;
}
