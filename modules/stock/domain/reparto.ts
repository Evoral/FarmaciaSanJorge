/**
 * Consumes abiertas (oldest `fechaApertura` first, deterministic tie-break)
 * then cerradas FEFO, excluding expired (`fecha_vencimiento_vigente`).
 */
import { Decimal } from "decimal.js";
import { dec } from "@/shared/decimal";

export interface PartidaDisponible {
  id: string;
  cantidadDisponible: Decimal | string;
  fechaVencimiento: string | null;
  fechaApertura: string | null;
}

export interface PropuestaLinea {
  partidaId: string;
  cantidad: Decimal;
}

export type PropuestaRepartoResultado =
  | { ok: true; lineas: readonly PropuestaLinea[] }
  | { ok: false; motivo: "STOCK_INSUFICIENTE"; faltante: Decimal };

export function estaVencida(fechaVencimiento: string | null, jornadaActual: string): boolean {
  return fechaVencimiento !== null && fechaVencimiento < jornadaActual;
}

function compararVencimiento(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
}

export function ordenarParaConsumo<T extends PartidaDisponible>(partidas: readonly T[], jornadaActual: string): T[] {
  const elegibles = partidas.filter(
    (p) => !estaVencida(p.fechaVencimiento, jornadaActual) && dec(p.cantidadDisponible).greaterThan(0),
  );

  const abiertas = elegibles
    .filter((p) => p.fechaApertura !== null)
    .slice()
    .sort((a, b) => (a.fechaApertura! < b.fechaApertura! ? -1 : a.fechaApertura! > b.fechaApertura! ? 1 : 0));

  const cerradas = elegibles
    .filter((p) => p.fechaApertura === null)
    .slice()
    .sort((a, b) => compararVencimiento(a.fechaVencimiento, b.fechaVencimiento));

  return [...abiertas, ...cerradas];
}

export function proponerReparto(
  partidas: readonly PartidaDisponible[],
  cantidadRequerida: Decimal | string,
  jornadaActual: string,
): PropuestaRepartoResultado {
  const requerida = dec(cantidadRequerida);
  if (!requerida.greaterThan(0)) {
    throw new RangeError("proponerReparto: cantidadRequerida must be greater than zero.");
  }

  const ordenDeConsumo = ordenarParaConsumo(partidas, jornadaActual);

  const lineas: PropuestaLinea[] = [];
  let restante = requerida;

  for (const partida of ordenDeConsumo) {
    if (!restante.greaterThan(0)) break;
    const disponible = dec(partida.cantidadDisponible);
    const aTomar = Decimal.min(disponible, restante);
    lineas.push({ partidaId: partida.id, cantidad: aTomar });
    restante = restante.minus(aTomar);
  }

  if (restante.greaterThan(0)) {
    return { ok: false, motivo: "STOCK_INSUFICIENTE", faltante: restante };
  }

  return { ok: true, lineas };
}
