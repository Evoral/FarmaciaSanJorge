/**
 * Every AJUSTE subtracts (a surplus is a new partida). Internal command stays
 * unexported so DT co-signature always runs in its own tx first; lock-before-read
 * serializes concurrent ajustes and reservas (openspec/specs/reserva-stock-preparacion/spec.md).
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import type { ExecuteOptions } from "@/shared/usecase";
import { DomainError, NotFoundError, ValidationError } from "@/shared/errors";
import { uuid, nonEmptyString } from "@/shared/validation";
import { MOTIVOS_AJUSTE, positiveDecimalString, ajusteExcedeSaldo, rechazoUnidadAjuste, requiereAsientoContralor, type RechazoUnidadAjuste } from "../domain/partida";
import { dec, Decimal } from "@/shared/decimal";
import { formatCantidadExacta } from "@/shared/format/cantidad";
import type { Prisma } from "@/generated/prisma/client";
import type { AuthenticatedSession } from "@/shared/auth/session";
import {
  lockPartidaParaAccion,
  getPartidaParaAccion,
  getReservadoEnPreparacion,
} from "../infrastructure/partida-repository";
import { insertAjuste } from "../infrastructure/ajuste-repository";
import { insertAsientoContralorStock } from "../infrastructure/ingreso-repository";
import {
  getUnidadesParaConversion,
  convertirUnidad,
  getDrogaParaIngreso,
  getFechaActivacionContralor,
} from "../infrastructure/referencias-repository";
import { verificarCoFirmaDtCommand } from "./verificar-co-firma-dt";

const registrarAjusteInternalInput = z.object({
  partidaId: uuid,
  cantidad: positiveDecimalString,
  unidadId: uuid.optional(),
  motivoAjuste: z.enum(MOTIVOS_AJUSTE),
  observacion: nonEmptyString,
  /** Set only by `registrarAjusteStock` after DT co-signature verification. */
  autorizadoPorId: uuid,
});

export interface RegistrarAjusteInput {
  partidaId: string;
  cantidad: string;
  unidadId?: string;
  motivoAjuste: (typeof MOTIVOS_AJUSTE)[number];
  observacion: string;
  dtUsuarioId: string;
  dtPassword: string;
}

const MENSAJES_RECHAZO_UNIDAD: Record<RechazoUnidadAjuste, (simbolo: string, simboloBase: string) => string> = {
  BAJA: (simbolo) => `La unidad ${simbolo} está dada de baja. Elegí otra unidad.`,
  OTRA_MAGNITUD: (simbolo, simboloBase) => `La unidad ${simbolo} no corresponde a esta droga, que se mide en ${simboloBase}.`,
  NO_HABILITADA: (simbolo) => `La unidad ${simbolo} no está habilitada para ajustes de esta droga. Elegí una de las unidades ofrecidas.`,
};

/** Unexported: reachable only through `registrarAjusteStock`. */
const registrarAjusteInternalCommand = defineCommand({
  name: "stock.ajuste.registrar",
  permiso: "stock.ajuste.registrar",
  input: registrarAjusteInternalInput,
  audit: { entidad: "movimiento_stock", accion: TipoAccion.CREAR },
  handler: async ({ tx, session, input }) => {
    const ajuste = await registrarAjusteEnTx(tx, session, input);
    return {
      output: { id: ajuste.id },
      audit: { entidadId: ajuste.id, valorNuevo: ajuste.valorNuevo, autorizadoPorId: input.autorizadoPorId },
    };
  },
});

export interface AjusteEnTxInput {
  partidaId: string;
  /** In `unidadId` (omitted = the droga's unidad base). */
  cantidad: Decimal;
  unidadId?: string;
  motivoAjuste: (typeof MOTIVOS_AJUSTE)[number];
  observacion: string;
  /** Must come from a co-firma verified in the same request, never from client input. */
  autorizadoPorId: string;
  /** A pérdida during this preparación: links the movimiento to it and lets it consume the preparación's OWN reserva. */
  preparacionId?: string;
}

/**
 * The ajuste itself (lock, fresh read, unit conversion, saldo + reserva check, INSERT), inside the caller's
 * transaction. Returns the movimiento and the audit's `valorNuevo`; the caller writes the audit.
 */
export async function registrarAjusteEnTx(
  tx: Prisma.TransactionClient,
  session: AuthenticatedSession,
  input: AjusteEnTxInput,
): Promise<{ id: string; valorNuevo: Record<string, string> }> {
  const locked = await lockPartidaParaAccion(tx, session.tenantId, input.partidaId);
  if (!locked) throw new NotFoundError("Partida no encontrada.");

  const partida = await getPartidaParaAccion(tx, session.tenantId, input.partidaId);
  if (!partida) throw new NotFoundError("Partida no encontrada.");

  const unidadId = input.unidadId ?? partida.unidadBaseId;
  const unidades = await getUnidadesParaConversion(tx, [unidadId, partida.unidadBaseId]);
  const unidadBase = unidades.get(partida.unidadBaseId);
  if (!unidadBase) throw new Error(`registrarAjuste: unidad base ${partida.unidadBaseId} not found`);
  const unidad = unidades.get(unidadId);
  if (!unidad) throw new ValidationError("La unidad elegida no existe.", { fields: ["unidadId"] });
  const rechazo = rechazoUnidadAjuste(unidad, unidadBase);
  if (rechazo) {
    throw new ValidationError(MENSAJES_RECHAZO_UNIDAD[rechazo](unidad.simbolo, unidadBase.simbolo), { fields: ["unidadId"] });
  }

  const cantidadIngresada = input.cantidad.toFixed();
  const cantidadBase = dec(await convertirUnidad(tx, cantidadIngresada, unidad.id, unidadBase.id)).toFixed();
  const disponible = dec(partida.cantidadDisponible);
  if (ajusteExcedeSaldo(dec(cantidadBase), disponible)) {
    const disponibleEnUnidad = await convertirUnidad(tx, partida.cantidadDisponible, unidadBase.id, unidad.id);
    throw new DomainError(
      `La cantidad a descontar (${formatCantidadExacta(cantidadIngresada, unidad.simbolo)}) supera el saldo disponible de la partida (${formatCantidadExacta(disponibleEnUnidad, unidad.simbolo)}).`,
      { fields: ["cantidad"] },
    );
  }

  // Only the free part: saldo físico minus what OTHER preparaciones INICIADA reserved (all of them for a plain ajuste).
  const reservado = await getReservadoEnPreparacion(tx, session.tenantId, input.partidaId, input.preparacionId ?? null);
  const libre = Decimal.max(disponible.minus(dec(reservado.cantidad)), 0);
  if (ajusteExcedeSaldo(dec(cantidadBase), libre)) {
    const [reservadoEnUnidad, libreEnUnidad] = await Promise.all([
      convertirUnidad(tx, reservado.cantidad, unidadBase.id, unidad.id),
      convertirUnidad(tx, libre.toFixed(), unidadBase.id, unidad.id),
    ]);
    const recetas = reservado.recetas.map((n) => `Nº ${n}`).join(", ");
    throw new DomainError(
      `Hay ${formatCantidadExacta(reservadoEnUnidad, unidad.simbolo)} reservados en preparación (receta ${recetas}): solo podés ajustar ${formatCantidadExacta(libreEnUnidad, unidad.simbolo)}.`,
      { fields: ["cantidad"] },
    );
  }

  const movimiento = await insertAjuste(tx, {
    tenantId: session.tenantId,
    partidaId: input.partidaId,
    cantidad: cantidadBase,
    motivoAjuste: input.motivoAjuste,
    observacion: input.observacion,
    registradoPorId: session.usuario.id,
    autorizadoPorId: input.autorizadoPorId,
    preparacionId: input.preparacionId ?? null,
  });

  // INV-L08: an ajuste (merma, pérdida, vencimiento) of a controlled droga with the contralor activo is an AJUSTE of
  // its libro (security audit P3-01).
  const droga = await getDrogaParaIngreso(tx, session.tenantId, partida.drogaId);
  if (droga && requiereAsientoContralor(droga.tipoControl, await getFechaActivacionContralor(tx, session.tenantId), new Date())) {
    await insertAsientoContralorStock(tx, {
      tenantId: session.tenantId,
      tipo: "AJUSTE",
      drogaId: partida.drogaId,
      drogaDescripcion: partida.drogaNombre,
      cantidad: cantidadBase,
      unidadMedidaId: partida.unidadBaseId,
      movimientoStockId: movimiento.id,
      numeroValeAdquisicion: null,
      registradoPorId: session.usuario.id,
    });
  }

  return {
    id: movimiento.id,
    valorNuevo: {
      partidaId: input.partidaId,
      partida: `${partida.drogaNombre} · lote ${partida.lote}`,
      cantidad: cantidadBase,
      unidadBase: unidadBase.simbolo,
      cantidadIngresada,
      unidadIngresada: unidad.simbolo,
      motivoAjuste: input.motivoAjuste,
      observacion: input.observacion,
      ...(input.preparacionId ? { preparacionId: input.preparacionId } : {}),
    },
  };
}

/**
 * Verifies the DT's co-firma in its own tx first (rate-limited, audits failures)
 * and passes the verified DT id to the internal command.
 */
export async function registrarAjusteStock(input: RegistrarAjusteInput, options?: ExecuteOptions): Promise<{ id: string }> {
  const coFirma = await verificarCoFirmaDtCommand.execute({ dtUsuarioId: input.dtUsuarioId, password: input.dtPassword }, options);
  if (!coFirma.ok) {
    throw new DomainError(coFirma.message);
  }
  return registrarAjusteInternalCommand.execute(
    {
      partidaId: input.partidaId,
      cantidad: input.cantidad,
      unidadId: input.unidadId,
      motivoAjuste: input.motivoAjuste,
      observacion: input.observacion,
      autorizadoPorId: coFirma.dtUsuarioId,
    },
    options,
  );
}
