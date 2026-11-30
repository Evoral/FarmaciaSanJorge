/**
 * Initiates a preparación (`iniciarPreparacionEnTx` is called by `reservarStockPreparacion`).
 * Does not change receta estado (openspec/specs/reserva-stock-preparacion/spec.md); auto-takes untaken recetas.
 * Locks ficha -> receta -> item_receta before checking vigencia and uniqueness (DB backstops: INV-P02, `uq_preparacion_item_viva`).
 */
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { DomainError, NotFoundError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { evaluarFichaDeItemEnTx } from "@/modules/elaboracion/application/estado-ficha";
import { ESTADOS_RECETA_EN_LABORATORIO } from "../domain/toma";
import {
  lockFichaTecnicaParaIniciar,
  getFichaParaIniciar,
  getPreparacionActivaDeFicha,
  getPreparacionVivaDeItem,
  insertPreparacion,
  lockItemRecetaParaReserva,
  lockRecetaParaTransicion,
  getTomaDeReceta,
  setTomaDeReceta,
} from "../infrastructure/preparacion-repository";

const iniciarPreparacionInput = z.object({ fichaTecnicaId: uuid });

export interface IniciarPreparacionInput {
  fichaTecnicaId: string;
}

export const iniciarPreparacionCommand = defineCommand({
  name: "preparaciones.iniciar",
  permiso: "preparaciones.iniciar",
  input: iniciarPreparacionInput,
  audit: { entidad: "preparacion", accion: TipoAccion.CREAR },
  handler: async ({ tx, session, input }) => {
    const iniciada = await iniciarPreparacionEnTx(tx, session, input.fichaTecnicaId);
    return {
      output: { id: iniciada.id },
      audit: {
        entidadId: iniciada.id,
        valorNuevo: {
          fichaTecnicaId: input.fichaTecnicaId,
          fichaTecnica: iniciada.fichaTecnica,
          // Only recorded when starting also took the receta.
          ...(iniciada.tomadaPor ? { tomadaPor: iniciada.tomadaPor } : {}),
        },
      },
    };
  },
});

export async function iniciarPreparacionEnTx(
  tx: Prisma.TransactionClient,
  session: AuthenticatedSession,
  fichaTecnicaId: string,
): Promise<{ id: string; fichaTecnica: string; tomadaPor: string | null }> {
  const locked = await lockFichaTecnicaParaIniciar(tx, session.tenantId, fichaTecnicaId);
  if (!locked) throw new NotFoundError("Ficha técnica no encontrada.");

  const ficha = await getFichaParaIniciar(tx, session.tenantId, fichaTecnicaId);
  if (!ficha) throw new NotFoundError("Ficha técnica no encontrada.");

  // Lock receta then ítem before reading estado/vigencia.
  if (!(await lockRecetaParaTransicion(tx, session.tenantId, ficha.recetaId))) throw new NotFoundError("Receta no encontrada.");
  const toma = await getTomaDeReceta(tx, session.tenantId, ficha.recetaId);
  if (!toma) throw new NotFoundError("Receta no encontrada.");
  if (!ESTADOS_RECETA_EN_LABORATORIO.has(toma.estado)) {
    throw new DomainError(`No se puede iniciar una preparación: la receta está en estado ${toma.estado}.`);
  }
  if (!(await lockItemRecetaParaReserva(tx, session.tenantId, ficha.itemRecetaId))) throw new NotFoundError("Ítem de receta no encontrado.");

  const estadoFicha = await evaluarFichaDeItemEnTx(tx, session.tenantId, ficha.itemRecetaId, fichaTecnicaId);
  if (!estadoFicha.vigente) throw new DomainError(estadoFicha.mensaje);

  const activa = await getPreparacionActivaDeFicha(tx, session.tenantId, fichaTecnicaId);
  if (activa) {
    throw new DomainError(`Ya existe una preparación activa (estado ${activa.estado}) para esta ficha técnica.`);
  }
  const viva = await getPreparacionVivaDeItem(tx, session.tenantId, ficha.itemRecetaId);
  if (viva) {
    throw new DomainError(
      viva.estado === "CONFIRMADA"
        ? "Este ítem ya está confirmado: no se puede volver a preparar."
        : "Este ítem ya tiene una preparación en curso (stock reservado): recargá la página.",
    );
  }

  const preparacion = await insertPreparacion(tx, {
    tenantId: session.tenantId,
    fichaTecnicaId,
    iniciadaPorId: session.usuario.id,
  });

  let tomadaPor: string | null = null;
  if (toma.tomadaPorId === null) {
    await setTomaDeReceta(tx, session.tenantId, ficha.recetaId, session.usuario.id);
    tomadaPor = `${session.usuario.apellido}, ${session.usuario.nombre}`;
  }

  return { id: preparacion.id, fichaTecnica: `Receta Nº ${ficha.recetaNumeroInterno} · versión ${ficha.version}`, tomadaPor };
}

export async function iniciarPreparacion(input: IniciarPreparacionInput): Promise<{ id: string }> {
  return iniciarPreparacionCommand.execute(input);
}
