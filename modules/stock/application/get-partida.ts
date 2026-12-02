/** openspec/specs/reserva-stock-preparacion/spec.md, openspec/specs/reanalisis-partida/spec.md */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { uuid } from "@/shared/validation";
import { NotFoundError } from "@/shared/errors";
import { estadoVencimientoPartida, type EstadoVencimientoPartida } from "../domain/vencimiento-partida";
import {
  getPartidaParaAccion,
  getReservadoEnPreparacion,
  listReanalisisDePartida,
} from "../infrastructure/partida-repository";
import type { PartidaParaAccion, ReanalisisItem } from "../infrastructure/partida-repository";
import { getDiasAlertaVencimiento, jornadaActualTenant } from "../infrastructure/referencias-repository";
import { esDtVigenteHoy } from "../infrastructure/co-firma-repository";
import { getElaboracionDePartida, listLotesElaboradosDesde, type ElaboracionDePartida } from "../infrastructure/elaboracion-lote-repository";
import type { TipoElaboracion } from "@/generated/prisma/enums";

export type { ElaboracionDePartida };

export type { ReanalisisItem };

export interface PartidaDetalle extends PartidaParaAccion {
  cantidadReservada: string;
  recetasConReserva: string[];
  jornadaActual: string;
  diasAlertaVencimiento: number;
  estadoVencimiento: EstadoVencimientoPartida;
  reanalisis: ReanalisisItem[];
  sesionEsDtVigente: boolean;
  elaboracion: ElaboracionDePartida | null;
  lotesElaborados: { partidaId: string; lote: string; drogaNombre: string; tipo: TipoElaboracion; cantidadConsumida: string }[];
}

const getPartidaInput = z.object({ id: uuid });

export const getPartidaQuery = defineQuery({
  name: "stock.partida.ver",
  permiso: "stock.ver",
  input: getPartidaInput,
  handler: async ({ tx, session, input }) => {
    const partida = await getPartidaParaAccion(tx, session.tenantId, input.id);
    if (!partida) throw new NotFoundError("Partida no encontrada.");
    const reservado = await getReservadoEnPreparacion(tx, session.tenantId, partida.id);
    const jornadaActual = await jornadaActualTenant(tx, session.tenantId);
    const diasAlertaVencimiento = await getDiasAlertaVencimiento(tx, session.tenantId);
    const vigente = partida.fechaVencimientoVigente ? partida.fechaVencimientoVigente.toISOString().slice(0, 10) : null;
    const detalle: PartidaDetalle = {
      ...partida,
      cantidadReservada: reservado.cantidad,
      recetasConReserva: reservado.recetas,
      jornadaActual,
      diasAlertaVencimiento,
      estadoVencimiento: estadoVencimientoPartida(vigente, jornadaActual, diasAlertaVencimiento),
      reanalisis: await listReanalisisDePartida(tx, session.tenantId, partida.id),
      sesionEsDtVigente: await esDtVigenteHoy(tx, session.tenantId, session.usuario.id),
      elaboracion: partida.origen === "ELABORACION_PROPIA" ? await getElaboracionDePartida(tx, session.tenantId, partida.id) : null,
      lotesElaborados: await listLotesElaboradosDesde(tx, session.tenantId, partida.id),
    };
    return detalle;
  },
});

export async function getPartida(id: string): Promise<PartidaDetalle> {
  return getPartidaQuery.execute({ id });
}
