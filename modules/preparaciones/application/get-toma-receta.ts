/**
 * Read-only query for the toma workspace (openspec/specs/reserva-stock-preparacion/spec.md R18/R20/R21/R22).
 * Embedded receta editing uses `recetas.ver`.
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { uuid } from "@/shared/validation";
import { MENSAJE_VENCIDA_REQUIERE_DT, estadoVencimientoPartida, textoPorVencer } from "@/modules/stock/domain/vencimiento-partida";
import { diasAlertaVencimientoEnTx } from "@/modules/stock/application/dias-alerta-vencimiento";
import { evaluarFichaDeItemEnTx } from "@/modules/elaboracion/application/estado-ficha";
import { motivoEtiquetaNoImprimible } from "../domain/etiqueta";
import { getMesesVencimientoPreparado, jornadaActualTenant } from "../infrastructure/preparacion-repository";
import { getRecetaDeToma } from "../infrastructure/toma-queries";
import type {
  FichaDeItemToma as FichaDeItemTomaBase,
  ItemDeToma as ItemDeTomaBase,
  LineaDeFichaToma as LineaDeFichaTomaBase,
  PreparacionDeItemToma as PreparacionDeItemTomaBase,
  RecetaDeToma as RecetaDeTomaBase,
  ReservaDeItemToma as ReservaDeItemTomaBase,
} from "../infrastructure/toma-queries";
import { asignacionDeLinea, cargarPartidasPorDroga, esLineaPesable } from "./partidas-para-pesar";
import type { PartidaParaPesar } from "./partidas-para-pesar";

export type { PartidaParaPesar };

export interface LineaDeFichaToma extends LineaDeFichaTomaBase {
  partidas: PartidaParaPesar[] | null;
  faltante: string | null;
}

export interface FichaDeItemToma extends Omit<FichaDeItemTomaBase, "lineas"> {
  lineas: LineaDeFichaToma[];
}

export interface ReservaDeItemToma extends ReservaDeItemTomaBase {
  /** "Vence en N días" or vencida warning (openspec/specs/reanalisis-partida/spec.md); `null` otherwise. */
  avisoVencimiento: string | null;
  vencida: boolean;
}

export interface PreparacionDeItemToma extends Omit<PreparacionDeItemTomaBase, "reservas"> {
  reservas: ReservaDeItemToma[];
  etiquetaNoImprimible: string | null;
}

export interface ItemDeToma extends Omit<ItemDeTomaBase, "ficha" | "preparacion"> {
  ficha: FichaDeItemToma | null;
  preparacion: PreparacionDeItemToma | null;
  fichaDesactualizada: string | null;
}

export interface RecetaDeToma extends Omit<RecetaDeTomaBase, "items"> {
  items: ItemDeToma[];
  mesesVencimientoPreparado: number;
}

const getTomaRecetaInput = z.object({ recetaId: uuid });

export const getTomaRecetaQuery = defineQuery({
  name: "preparaciones.toma.ver",
  permiso: "preparaciones.iniciar",
  input: getTomaRecetaInput,
  handler: async ({ tx, session, input }): Promise<RecetaDeToma | null> => {
    const receta = await getRecetaDeToma(tx, session.tenantId, input.recetaId);
    if (!receta) return null;

    const desactualizada = new Map<string, string>();
    for (const item of receta.items) {
      if (item.preparacion || !item.ficha) continue;
      const estado = await evaluarFichaDeItemEnTx(tx, session.tenantId, item.id, item.ficha.id);
      if (!estado.vigente) desactualizada.set(item.id, estado.mensaje);
    }

    const porReservar = (item: ItemDeTomaBase) => item.preparacion === null && !desactualizada.has(item.id);
    const lineasPorPesar = (item: ItemDeTomaBase) => (porReservar(item) ? (item.ficha?.lineas ?? []) : []);
    const partidasPorDroga = await cargarPartidasPorDroga(
      tx,
      session.tenantId,
      receta.items.flatMap((item) => lineasPorPesar(item).filter(esLineaPesable).map((l) => l.drogaId)),
    );

    const hayReservas = receta.items.some((item) => (item.preparacion?.reservas.length ?? 0) > 0);
    const jornada = hayReservas ? await jornadaActualTenant(tx, session.tenantId) : "";
    const diasAlerta = hayReservas ? await diasAlertaVencimientoEnTx(tx, session.tenantId) : 0;
    const conVencimiento = (reserva: ReservaDeItemTomaBase): ReservaDeItemToma => {
      const estado = estadoVencimientoPartida(reserva.fechaVencimiento, jornada, diasAlerta);
      const aviso =
        estado === "VENCIDA" ? MENSAJE_VENCIDA_REQUIERE_DT : estado === "POR_VENCER" && reserva.fechaVencimiento ? textoPorVencer(reserva.fechaVencimiento, jornada) : null;
      return { ...reserva, avisoVencimiento: aviso, vencida: estado === "VENCIDA" };
    };

    return {
      ...receta,
      mesesVencimientoPreparado: await getMesesVencimientoPreparado(tx, session.tenantId),
      items: receta.items.map((item) => ({
        ...item,
        fichaDesactualizada: desactualizada.get(item.id) ?? null,
        preparacion: item.preparacion
          ? {
              ...item.preparacion,
              reservas: item.preparacion.reservas.map(conVencimiento),
              etiquetaNoImprimible:
                item.preparacion.estado === "CONFIRMADA"
                  ? motivoEtiquetaNoImprimible({ recetaEstado: receta.estado, asientoSinEfecto: item.preparacion.asientoSinEfecto, asientoNumeroCorrelativo: null })
                  : null,
            }
          : null,
        ficha: item.ficha
          ? {
              ...item.ficha,
              lineas: item.ficha.lineas.map((linea) => {
                const asignacion = porReservar(item) ? asignacionDeLinea(partidasPorDroga, linea) : null;
                return { ...linea, partidas: asignacion?.partidas ?? null, faltante: asignacion?.faltante ?? null };
              }),
            }
          : null,
      })),
    };
  },
});

export async function getTomaReceta(recetaId: string): Promise<RecetaDeToma | null> {
  return getTomaRecetaQuery.execute({ recetaId });
}
