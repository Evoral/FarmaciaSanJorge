/**
 * The DT signs with their own full password (never a PIN) verified in its own transaction before calling the
 * non-exported internal command, so no caller can bypass the password check.
 * `director_tecnico_id`, `designacion_id` (INV-U04), and DB-set `fecha_firma` (INV-C20) are never trusted from client input.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import type { ExecuteOptions } from "@/shared/usecase";
import { DomainError, InvariantViolationError, mapDbError } from "@/shared/errors";
import { fechaIso } from "../domain/filtros";
import { mensajeParaInvarianteFirma } from "../domain/mensajes-invariantes";
import { MOTIVO_DEMORA_VALUES, validarMotivoDemoraParaFirma } from "../domain/motivo-demora";
import { calcularFueraDeTermino } from "../domain/demora";
import { validarConfirmacionNumeracion, type NumeracionLibro } from "../domain/numeracion";
import {
  getDesignacionVigenteEnFecha,
  firmarCierreDb,
  listLibrosPorFijarNumeracion,
} from "../infrastructure/cierre-repository";
import { jornadaActualTenant, getPlazoFirmaDias } from "../infrastructure/referencias-repository";
import { verificarPasswordFirmaCommand } from "./verificar-password-firma";

const firmarCierreInternalInput = z.object({
  fecha: fechaIso,
  motivoDemora: z.enum(MOTIVO_DEMORA_VALUES).optional(),
  motivoDemoraDetalle: z.string().trim().max(2000).optional(),
  numeracionConfirmada: z.array(z.object({ libroId: z.string().uuid(), numeroInicial: z.string() })).default([]),
});

export interface FirmarCierreInput {
  fecha: string;
  /** DT's own full password (never a PIN). */
  password: string;
  motivoDemora?: (typeof MOTIVO_DEMORA_VALUES)[number];
  motivoDemoraDetalle?: string;
  /** INV-L26: starting numbers confirmed by the DT for libros this cierre fixes; required when any libro is unfixed. */
  numeracionConfirmada?: NumeracionLibro[];
}

export interface CierreFirmadoOutput {
  id: string;
  fecha: string;
  cantidadAsientos: number;
  fueraDeTermino: boolean;
}

/** Non-exported so callers cannot bypass password verification in `firmarCierre`. */
const firmarCierreInternalCommand = defineCommand({
  name: "cierres.jornada.firmar",
  permiso: "cierres.firmar",
  input: firmarCierreInternalInput,
  audit: { entidad: "cierre_diario", accion: TipoAccion.FIRMAR },
  handler: async ({ tx, session, input }) => {
    const designacion = await getDesignacionVigenteEnFecha(tx, session.tenantId, session.usuario.id, input.fecha);
    if (!designacion) {
      throw new DomainError("No tenés una designación de Director Técnico vigente para esa fecha.");
    }

    // App-level pre-checks; the DB (INV-C21, INV-C18, OTRO+detalle CHECK) remains the real backstop.
    const jornadaActual = await jornadaActualTenant(tx, session.tenantId);
    if (input.fecha >= jornadaActual) {
      throw new DomainError(mensajeParaInvarianteFirma("INV-C21"));
    }
    const plazoFirmaDias = await getPlazoFirmaDias(tx, session.tenantId);
    const fueraDeTermino = calcularFueraDeTermino({ jornadaActual, fecha: input.fecha, plazoFirmaDias });
    const validacionMotivo = validarMotivoDemoraParaFirma({
      fueraDeTermino,
      motivoDemora: input.motivoDemora ?? null,
      motivoDemoraDetalle: input.motivoDemoraDetalle ?? null,
    });
    if (!validacionMotivo.ok) {
      throw new DomainError(validacionMotivo.error);
    }

    // INV-L26: the libros this cierre fixes, read under the cierre's own lock so they cannot be renumbered before
    // fsj.cierre_diario_firmar (same transaction) fixes them.
    const porFijar = await listLibrosPorFijarNumeracion(tx, session.tenantId, input.fecha, { bloquear: true });
    const confirmacion = validarConfirmacionNumeracion(porFijar, input.numeracionConfirmada);
    if (!confirmacion.ok) {
      throw new DomainError(confirmacion.error, { fields: ["confirmaNumeracion"] });
    }

    try {
      const cierre = await firmarCierreDb(tx, {
        tenantId: session.tenantId,
        fecha: input.fecha,
        directorTecnicoId: session.usuario.id,
        designacionId: designacion.id,
        motivoDemora: input.motivoDemora ?? null,
        motivoDemoraDetalle: input.motivoDemoraDetalle ?? null,
      });

      const output: CierreFirmadoOutput = {
        id: cierre.id,
        fecha: cierre.fecha,
        cantidadAsientos: cierre.cantidadAsientos,
        fueraDeTermino: cierre.fueraDeTermino,
      };
      return {
        output,
        audit: {
          entidadId: cierre.id,
          motivo: input.motivoDemora ? `Motivo de demora: ${input.motivoDemora}${input.motivoDemoraDetalle ? ` — ${input.motivoDemoraDetalle}` : ""}` : undefined,
          valorNuevo: {
            fecha: input.fecha,
            cantidadAsientos: cierre.cantidadAsientos,
            fueraDeTermino: cierre.fueraDeTermino,
            motivoDemora: input.motivoDemora ?? null,
            ...(porFijar.length > 0 ? { numeracionFijada: porFijar.map((l) => ({ libro: l.tipo, numeroInicial: l.numeroInicial })) } : {}),
          },
        },
      };
    } catch (e) {
      // Map DB invariant violations here (e.g. from a race past pre-checks) because withTenantTransaction only maps errors escaping the whole handler.
      const mapped = mapDbError(e);
      if (mapped instanceof InvariantViolationError) {
        throw new DomainError(mensajeParaInvarianteFirma(mapped.invariantCode), { cause: mapped });
      }
      throw mapped;
    }
  },
});

/** Verifies the DT's password in its own transaction before signing. `options` is for unit-test session injection only. */
export async function firmarCierre(input: FirmarCierreInput, options?: ExecuteOptions): Promise<CierreFirmadoOutput> {
  const passwordOk = await verificarPasswordFirmaCommand.execute({ password: input.password }, options);
  if (!passwordOk.ok) {
    throw new DomainError(passwordOk.message);
  }
  return firmarCierreInternalCommand.execute(
    { fecha: input.fecha, motivoDemora: input.motivoDemora, motivoDemoraDetalle: input.motivoDemoraDetalle, numeracionConfirmada: input.numeracionConfirmada },
    options,
  );
}
