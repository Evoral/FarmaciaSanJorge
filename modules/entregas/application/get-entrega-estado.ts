import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { defineQuery } from "@/shared/usecase";
import { NotFoundError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { listDtParaCoFirmaEnTx } from "@/modules/stock/application/list-dt-para-co-firma";
import { calcularItemsEntregables, domicilioDeEnvio } from "../domain/entrega";
import { jornadaVencimientoRetiro, preparadosVencidos, puedeReactivar } from "../domain/retiro-vencido";
import type { PreparadoVencido } from "../domain/retiro-vencido";
import {
  getRecetaParaEntrega,
  getItemsParaEntrega,
  getEntregaPorReceta,
  getRepartidorDeEntrega,
  hayRepartidoresActivos,
  getDiasRetiroVencido,
  getPreparadosConVencimiento,
  getRetiroVencidoDeReceta,
  jornadaActualTenant,
  zonaHorariaTenant,
} from "../infrastructure/entrega-repository";
import type { EntregaRow, RepartidorDeEntrega } from "../infrastructure/entrega-repository";
import type { EstadoReceta } from "@/modules/recetas/domain/receta";
import { nombreDeUsuario } from "@/shared/format/usuario";

const getEntregaEstadoInput = z.object({ recetaId: uuid });

export interface DtParaReactivar {
  id: string;
  label: string;
}

/** State shown for a RETIRO_VENCIDO receta (openspec/specs/retiro-vencido/spec.md). */
export interface RetiroVencidoEstado {
  vencioEl: string | null;
  /** Current `dias_retiro_vencido` (RV10: not the value at expiration). */
  diasRetiroVencido: number;
  /** RV4: archived recetas cannot be reactivated. */
  archivada: boolean;
  loteNumero: string | null;
  /** RV5: any expired preparado makes DT co-firma mandatory. */
  preparadosVencidos: PreparadoVencido[];
  dts: DtParaReactivar[];
  /** Operator is a vigente DT (still must enter their own password). */
  operadorEsDt: boolean;
}

export interface EntregaEstado {
  recetaId: string;
  estado: EstadoReceta;
  /** Reaching ENTREGADA requires payment (INV-R14); only an ENVIO may stay unpaid. */
  pagada: boolean;
  itemsEntregables: number;
  itemsExcluidos: number;
  entrega: EntregaRow | null;
  domicilioEnvio: string | null;
  repartidor: RepartidorDeEntrega | null;
  hayRepartidoresActivos: boolean;
  retiroVencido: RetiroVencidoEstado | null;
}

export const getEntregaEstadoQuery = defineQuery({
  name: "entregas.estado.ver",
  permiso: "entregas.registrar",
  input: getEntregaEstadoInput,
  handler: async ({ tx, session, input }): Promise<EntregaEstado> => {
    const receta = await getRecetaParaEntrega(tx, session.tenantId, input.recetaId);
    if (!receta) throw new NotFoundError("Receta no encontrada.");

    const items = await getItemsParaEntrega(tx, session.tenantId, input.recetaId);
    const entrega = await getEntregaPorReceta(tx, session.tenantId, input.recetaId);
    const { entregables, excluidos } = calcularItemsEntregables(items);

    return {
      recetaId: receta.id,
      estado: receta.estado,
      pagada: receta.pagada,
      itemsEntregables: entregables.length,
      itemsExcluidos: excluidos.length,
      entrega,
      domicilioEnvio: domicilioDeEnvio(receta.domicilioPaciente, receta.domicilioEntrega),
      repartidor: entrega?.repartidorId ? await getRepartidorDeEntrega(tx, session.tenantId, entrega.repartidorId) : null,
      hayRepartidoresActivos: await hayRepartidoresActivos(tx, session.tenantId),
      retiroVencido: receta.estado === "RETIRO_VENCIDO" ? await getRetiroVencidoEstado(tx, session, receta.id) : null,
    };
  },
});

async function getRetiroVencidoEstado(tx: Prisma.TransactionClient, session: AuthenticatedSession, recetaId: string): Promise<RetiroVencidoEstado> {
  const { tenantId } = session;
  const retiro = await getRetiroVencidoDeReceta(tx, tenantId, recetaId);
  if (!retiro) throw new NotFoundError("Receta no encontrada.");

  const dias = await getDiasRetiroVencido(tx, tenantId);
  const vencioEl = jornadaVencimientoRetiro({ preparadaEn: retiro.preparadaEn, dias, zonaHoraria: await zonaHorariaTenant(tx, tenantId) });

  const archivada = !puedeReactivar({ estado: "RETIRO_VENCIDO", loteArchivoId: retiro.loteArchivoId });
  // Same read and same jornada as the command's RV5 check, so the form asks for the co-firma exactly when the command will.
  const vencidos = archivada ? [] : preparadosVencidos(await getPreparadosConVencimiento(tx, tenantId, recetaId), await jornadaActualTenant(tx, tenantId));
  const dts = vencidos.length > 0 ? await listDtParaCoFirmaEnTx(tx, tenantId) : [];

  return {
    vencioEl,
    diasRetiroVencido: dias,
    archivada,
    loteNumero: retiro.loteNumero,
    preparadosVencidos: vencidos,
    dts: dts.map((dt) => ({ id: dt.usuarioId, label: nombreDeUsuario(dt) })),
    operadorEsDt: dts.some((dt) => dt.usuarioId === session.usuario.id),
  };
}

export async function getEntregaEstado(input: { recetaId: string }): Promise<EntregaEstado> {
  return getEntregaEstadoQuery.execute(input);
}
