/**
 * Computes per-lot physical weights and automatic assignments for the toma workspace
 * (openspec/specs/reserva-stock-preparacion/spec.md R21, openspec/specs/reanalisis-partida/spec.md):
 * usable lots in consumption order first, then expired lots with balance (flagged `vencida`, never part of the split).
 */
import type { Prisma } from "@/generated/prisma/client";
import { estaVencida, ordenarParaConsumo } from "@/modules/stock/domain/reparto";
import { MENSAJE_VENCIDA_REQUIERE_DT, estadoVencimientoPartida, textoPorVencer } from "@/modules/stock/domain/vencimiento-partida";
import { diasAlertaVencimientoEnTx } from "@/modules/stock/application/dias-alerta-vencimiento";
import { dec } from "@/shared/decimal";
import { convertirCantidad, mismaMagnitud, type UnidadDeConversion } from "@/shared/decimal/convertir-unidad";
import { factorDePartida, fisicoParaActivo } from "../domain/potencia";
import { esPartidaCompatibleConLinea, partidasCompatiblesConLinea, repartirLinea } from "../domain/reparto-linea";
import { jornadaActualTenant } from "../infrastructure/preparacion-repository";
import { listPartidasElegiblesDroga } from "../infrastructure/confirmacion-repository";
import type { PartidaElegible } from "../infrastructure/confirmacion-repository";

export interface PartidaParaPesar {
  id: string;
  lote: string;
  proveedorNombre: string;
  potenciaDeclarada: string | null;
  actividadDeclarada?: string | null;
  /** In the droga's unidad base (`unidadSimbolo`), not the línea's unit. */
  cantidadDisponible: string;
  unidadSimbolo: string;
  /** Physical weight of this partida for the whole línea, in the línea's unit (or `unidadSimbolo` for ACTIVIDAD). */
  cantidadAPesar: string;
  cantidadAPesarSimbolo?: string;
  vencida: boolean;
  avisoVencimiento: string | null;
  asignada: string | null;
}

export interface LineaPesable {
  drogaId: string;
  cantidadAPesar: string | null;
  esEnraseManual: boolean;
  unidad?: UnidadDeConversion;
  unidadStock?: UnidadDeConversion;
}

export interface PartidasPorDroga {
  jornada: string;
  diasAlerta: number;
  porDroga: ReadonlyMap<string, { consumo: readonly PartidaElegible[]; vencidas: readonly PartidaElegible[] }>;
}

export function esLineaPesable(linea: LineaPesable): boolean {
  return !linea.esEnraseManual && linea.cantidadAPesar !== null;
}

export async function cargarPartidasPorDroga(tx: Prisma.TransactionClient, tenantId: string, drogaIds: Iterable<string>): Promise<PartidasPorDroga> {
  const pendientes = new Set(drogaIds);
  const porDroga = new Map<string, { consumo: PartidaElegible[]; vencidas: PartidaElegible[] }>();
  if (pendientes.size === 0) return { jornada: "", diasAlerta: 0, porDroga };
  const jornada = await jornadaActualTenant(tx, tenantId);
  const diasAlerta = await diasAlertaVencimientoEnTx(tx, tenantId);
  for (const drogaId of pendientes) {
    const partidas = await listPartidasElegiblesDroga(tx, tenantId, drogaId);
    porDroga.set(drogaId, {
      consumo: ordenarParaConsumo(partidas, jornada),
      vencidas: partidas.filter((p) => estaVencida(p.fechaVencimiento, jornada)),
    });
  }
  return { jornada, diasAlerta, porDroga };
}

function avisoVencimiento(partida: PartidaElegible, jornada: string, diasAlerta: number): string | null {
  const estado = estadoVencimientoPartida(partida.fechaVencimiento, jornada, diasAlerta);
  if (estado === "VENCIDA") return MENSAJE_VENCIDA_REQUIERE_DT;
  if (estado === "POR_VENCER" && partida.fechaVencimiento !== null) return textoPorVencer(partida.fechaVencimiento, jornada);
  return null;
}

export function partidasDeLinea(partidasPorDroga: PartidasPorDroga, linea: LineaPesable): PartidaParaPesar[] | null {
  const activo = linea.cantidadAPesar;
  if (linea.esEnraseManual || activo === null) return null;
  const { jornada, diasAlerta } = partidasPorDroga;
  const deDroga = partidasPorDroga.porDroga.get(linea.drogaId);
  const tipoMagnitud = linea.unidad?.tipoMagnitud ?? "MASA";
  const esActividad = tipoMagnitud === "ACTIVIDAD";
  const aPesar = (p: PartidaElegible, vencida: boolean): PartidaParaPesar => {
    const compatible = esPartidaCompatibleConLinea(p, tipoMagnitud);
    const peso = compatible
      ? fisicoParaActivo(activo, factorDePartida(p), esActividad ? linea.unidadStock : undefined).toString()
      : "";
    return {
      id: p.id,
      lote: p.lote,
      proveedorNombre: p.proveedorNombre,
      potenciaDeclarada: p.potenciaDeclarada,
      actividadDeclarada: p.actividadDeclarada ?? null,
      cantidadDisponible: p.cantidadDisponible,
      unidadSimbolo: p.unidadSimbolo,
      cantidadAPesar: peso,
      cantidadAPesarSimbolo: esActividad ? p.unidadSimbolo : undefined,
      vencida,
      avisoVencimiento: avisoVencimiento(p, jornada, diasAlerta),
      asignada: null,
    };
  };
  return [...(deDroga?.consumo ?? []).map((p) => aPesar(p, false)), ...(deDroga?.vencidas ?? []).map((p) => aPesar(p, true))];
}

export interface LineaConUnidades extends LineaPesable {
  unidad: UnidadDeConversion;
  unidadStock: UnidadDeConversion;
}

export interface AsignacionDeLinea {
  partidas: PartidaParaPesar[];
  faltante: string | null;
}

export function asignacionDeLinea(partidasPorDroga: PartidasPorDroga, linea: LineaConUnidades): AsignacionDeLinea | null {
  const partidas = partidasDeLinea(partidasPorDroga, linea);
  const esActividad = linea.unidad.tipoMagnitud === "ACTIVIDAD";
  if (partidas === null || linea.cantidadAPesar === null || (!esActividad && !mismaMagnitud(linea.unidad, linea.unidadStock))) return null;
  const consumo = partidasCompatiblesConLinea(partidasPorDroga.porDroga.get(linea.drogaId)?.consumo ?? [], linea.unidad.tipoMagnitud);
  const requerida = esActividad ? dec(linea.cantidadAPesar) : convertirCantidad(dec(linea.cantidadAPesar), linea.unidad, linea.unidadStock);
  const resultado = repartirLinea(consumo, requerida, partidasPorDroga.jornada, false, linea.unidadStock);
  if (!resultado.ok) {
    const faltante = esActividad ? resultado.faltante : convertirCantidad(resultado.faltante, linea.unidadStock, linea.unidad);
    return { partidas, faltante: faltante.toFixed() };
  }
  const porPartida = new Map(
    resultado.partes.map((parte) => [
      parte.partidaId,
      (esActividad ? parte.cantidad : convertirCantidad(parte.cantidad, linea.unidadStock, linea.unidad)).toString(),
    ]),
  );
  return { partidas: partidas.map((p) => ({ ...p, asignada: porPartida.get(p.id) ?? null })), faltante: null };
}
