/**
 * Covers anulación of an asiento on an unsigned jornada (INV-L20: never touches stock or
 * `asiento_contralor`; the DB trigger flips `estado` to ANULADO).
 *
 * `anularAsientoInternalCommand` is not exported so no caller can pass an unverified `autorizadoPorId`:
 * `anularAsiento` is the sole entry point and runs DT co-signature (`verificarCoFirmaDtLibroCommand`)
 * in its own transaction first so rejected attempts are still audited.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import type { ExecuteOptions } from "@/shared/usecase";
import { DomainError, NotFoundError, InvariantViolationError, mapDbError } from "@/shared/errors";
import { uuid, nonEmptyString } from "@/shared/validation";
import { mensajeParaInvarianteAnulacion } from "../domain/mensajes-invariantes";
import { lockAsientoParaAnular, getAsientoParaAnular, insertAnulacionAsiento } from "../infrastructure/asiento-repository";
import { desvincularRecetaPorAsiento } from "../infrastructure/receta-coupling-repository";
import { verificarCoFirmaDtLibroCommand } from "./verificar-co-firma-dt";

const anularAsientoInternalInput = z.object({
  asientoId: uuid,
  motivo: nonEmptyString,
  /** Verified DT id from `verificarCoFirmaDtLibroCommand`; never from raw client input. */
  autorizadoPorId: uuid,
});

export interface AnularAsientoInput {
  asientoId: string;
  motivo: string;
  dtUsuarioId: string;
  dtPassword: string;
}

/** Not exported: callers must go through `anularAsiento` so DT co-signature is enforced. */
const anularAsientoInternalCommand = defineCommand({
  name: "libro.asiento.anular",
  permiso: "libro.anulacion.solicitar",
  input: anularAsientoInternalInput,
  audit: { entidad: "asiento_recetario", accion: TipoAccion.ANULAR },
  handler: async ({ tx, session, input }) => {
    const locked = await lockAsientoParaAnular(tx, session.tenantId, input.asientoId);
    if (!locked) throw new NotFoundError("Asiento no encontrado.");

    const asiento = await getAsientoParaAnular(tx, session.tenantId, input.asientoId);
    if (!asiento) throw new NotFoundError("Asiento no encontrado.");

    if (asiento.estado !== "VIGENTE") {
      throw new DomainError("El asiento ya fue anulado.");
    }
    if (asiento.cierreDiarioId !== null) {
      throw new DomainError("La jornada del asiento ya está firmada; corresponde un asiento rectificativo.");
    }

    try {
      const anulacion = await insertAnulacionAsiento(tx, {
        tenantId: session.tenantId,
        asientoId: input.asientoId,
        motivo: input.motivo,
        autorizadoPorId: input.autorizadoPorId,
        anuladoPorId: session.usuario.id,
      });

      // Anula the underlying receta in the same transaction only if all its items are now sin efecto.
      await desvincularRecetaPorAsiento(tx, {
        tenantId: session.tenantId,
        preparacionId: asiento.preparacionId,
        recetaId: asiento.recetaId,
        numeroCorrelativo: asiento.numeroCorrelativo,
        motivo: input.motivo,
        usuarioId: session.usuario.id,
      });

      return {
        output: { id: anulacion.id, asientoId: input.asientoId, numeroCorrelativo: asiento.numeroCorrelativo },
        audit: {
          entidadId: input.asientoId,
          motivo: input.motivo,
          autorizadoPorId: input.autorizadoPorId,
          valorNuevo: { asientoId: input.asientoId, asiento: `Nº ${asiento.numeroCorrelativo}`, motivo: input.motivo },
        },
      };
    } catch (e) {
      // withTenantTransaction only maps errors escaping the whole handler, so DB race rejections are mapped here.
      const mapped = mapDbError(e);
      if (mapped instanceof InvariantViolationError) {
        throw new DomainError(mensajeParaInvarianteAnulacion(mapped.invariantCode), { cause: mapped });
      }
      throw mapped;
    }
  },
});

/** Verifies DT co-signature in its own transaction first so rejections are audited before running the anulación. */
export async function anularAsiento(
  input: AnularAsientoInput,
  options?: ExecuteOptions,
): Promise<{ id: string; asientoId: string; numeroCorrelativo: string }> {
  const coFirma = await verificarCoFirmaDtLibroCommand.execute({ dtUsuarioId: input.dtUsuarioId, password: input.dtPassword }, options);
  if (!coFirma.ok) {
    throw new DomainError(coFirma.message);
  }
  return anularAsientoInternalCommand.execute(
    { asientoId: input.asientoId, motivo: input.motivo, autorizadoPorId: coFirma.dtUsuarioId },
    options,
  );
}
