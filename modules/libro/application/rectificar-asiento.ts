/**
 * Rectifies an asiento on a signed jornada (INV-L02/L18/L21: signed asientos cannot be anulled, so a new
 * RECTIFICATIVO asiento in the open jornada leaves the original sin efecto without touching stock or
 * `asiento_contralor`, INV-L20). `rectificarAsientoInternalCommand` is not exported so callers must go through
 * `rectificarAsiento`, which verifies DT co-signature in its own transaction first.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import type { ExecuteOptions } from "@/shared/usecase";
import { DomainError, NotFoundError, InvariantViolationError, mapDbError } from "@/shared/errors";
import { uuid, nonEmptyString } from "@/shared/validation";
import { mensajeParaInvarianteRectificacion } from "../domain/mensajes-invariantes";
import {
  lockAsientoParaAnular,
  getAsientoParaRectificar,
  insertAsientoRectificativo,
  insertRectificacionAsiento,
} from "../infrastructure/asiento-repository";
import { desvincularRecetaPorAsiento } from "../infrastructure/receta-coupling-repository";
import { verificarCoFirmaDtLibroCommand } from "./verificar-co-firma-dt";

const rectificarAsientoInternalInput = z.object({
  asientoOriginalId: uuid,
  motivo: nonEmptyString,
  /** Verified DT id from `verificarCoFirmaDtLibroCommand`; never from raw client input. */
  autorizadoPorId: uuid,
});

export interface RectificarAsientoInput {
  asientoOriginalId: string;
  motivo: string;
  dtUsuarioId: string;
  dtPassword: string;
}

/** Not exported: callers must go through `rectificarAsiento` so DT co-signature is enforced. */
const rectificarAsientoInternalCommand = defineCommand({
  name: "libro.asiento.rectificar",
  permiso: "libro.anulacion.solicitar",
  input: rectificarAsientoInternalInput,
  audit: { entidad: "asiento_recetario", accion: TipoAccion.ANULAR },
  handler: async ({ tx, session, input }) => {
    const locked = await lockAsientoParaAnular(tx, session.tenantId, input.asientoOriginalId);
    if (!locked) throw new NotFoundError("Asiento no encontrado.");

    const original = await getAsientoParaRectificar(tx, session.tenantId, input.asientoOriginalId);
    if (!original) throw new NotFoundError("Asiento no encontrado.");

    if (original.origen !== "SISTEMA") {
      throw new DomainError("Solo un asiento de origen sistema puede tener un rectificativo.");
    }
    if (original.estado !== "VIGENTE") {
      throw new DomainError("El asiento ya fue anulado: no corresponde un rectificativo.");
    }
    if (original.cierreDiarioId === null) {
      throw new DomainError(
        "La jornada de este asiento todavía está abierta: corresponde anularlo, no generar un rectificativo.",
      );
    }
    if (original.tieneRectificativo) {
      throw new DomainError("Este asiento ya tiene un rectificativo.");
    }

    try {
      const rectificativo = await insertAsientoRectificativo(tx, {
        tenantId: session.tenantId,
        asientoOriginalId: input.asientoOriginalId,
        pacienteTexto: original.pacienteTexto,
        medicoTexto: original.medicoTexto,
        formulaTexto: original.formulaTexto,
        registradoPorId: session.usuario.id,
      });

      await insertRectificacionAsiento(tx, {
        tenantId: session.tenantId,
        asientoRectificativoId: rectificativo.id,
        motivo: input.motivo,
        autorizadoPorId: input.autorizadoPorId,
        registradoPorId: session.usuario.id,
      });

      // Couple via the original asiento (the rectificativo has no preparacion/receta); only anulas the receta if all items are now sin efecto.
      await desvincularRecetaPorAsiento(tx, {
        tenantId: session.tenantId,
        preparacionId: original.preparacionId,
        recetaId: original.recetaId,
        numeroCorrelativo: original.numeroCorrelativo,
        motivo: input.motivo,
        usuarioId: session.usuario.id,
      });

      return {
        output: { id: rectificativo.id, asientoOriginalId: input.asientoOriginalId, numeroCorrelativo: rectificativo.numeroCorrelativo },
        audit: {
          entidadId: rectificativo.id,
          motivo: input.motivo,
          autorizadoPorId: input.autorizadoPorId,
          valorNuevo: {
            asientoOriginalId: input.asientoOriginalId,
            asientoOriginal: `Nº ${original.numeroCorrelativo}`,
            numeroCorrelativo: rectificativo.numeroCorrelativo,
            motivo: input.motivo,
          },
        },
      };
    } catch (e) {
      // withTenantTransaction only maps errors escaping the whole handler, so DB race rejections are mapped here.
      const mapped = mapDbError(e);
      if (mapped instanceof InvariantViolationError) {
        throw new DomainError(mensajeParaInvarianteRectificacion(mapped.invariantCode), { cause: mapped });
      }
      throw mapped;
    }
  },
});

/** Verifies DT co-signature in its own transaction first so rejections are audited before running the rectificación. */
export async function rectificarAsiento(
  input: RectificarAsientoInput,
  options?: ExecuteOptions,
): Promise<{ id: string; asientoOriginalId: string; numeroCorrelativo: string }> {
  const coFirma = await verificarCoFirmaDtLibroCommand.execute({ dtUsuarioId: input.dtUsuarioId, password: input.dtPassword }, options);
  if (!coFirma.ok) {
    throw new DomainError(coFirma.message);
  }
  return rectificarAsientoInternalCommand.execute(
    { asientoOriginalId: input.asientoOriginalId, motivo: input.motivo, autorizadoPorId: coFirma.dtUsuarioId },
    options,
  );
}
