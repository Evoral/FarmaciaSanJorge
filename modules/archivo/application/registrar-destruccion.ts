/**
 * Transitions `DESTRUCCION_AUTORIZADA` -> `DESTRUIDO` after verifying the DT's full password (never a PIN).
 * `DESTRUIDO` only records physical paper destruction; digital records (`receta`/`asiento`/adjuntos) are preserved.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import type { ExecuteOptions } from "@/shared/usecase";
import { fechaIso } from "@/shared/validation";
import { DomainError, NotFoundError, InvariantViolationError, mapDbError } from "@/shared/errors";
import { puedeRegistrarDestruccion, validarRegistroDestruccion } from "../domain/lote-archivo";
import { mensajeParaInvarianteArchivo } from "../domain/mensajes-invariantes";
import { lockLoteParaAccion, registrarDestruccionDb, jornadaActualTenant } from "../infrastructure/archivo-repository";
import { verificarPasswordDestruccionCommand } from "./verificar-password-destruccion";

const registrarDestruccionInternalInput = z.object({
  id: z.string().uuid(),
  fechaDestruccion: fechaIso,
});

export interface RegistrarDestruccionInput {
  id: string;
  fechaDestruccion: string;
  /** The DT's OWN full password -- never a PIN. */
  password: string;
}

/** Not exported: callers must go through `registrarDestruccion` so password verification runs first. */
const registrarDestruccionInternalCommand = defineCommand({
  name: "archivo.destruccion.registrar",
  permiso: "archivo.destruccion.gestionar",
  input: registrarDestruccionInternalInput,
  audit: { entidad: "lote_archivo_recetas", accion: TipoAccion.DESTRUIR },
  handler: async ({ tx, session, input }) => {
    const lote = await lockLoteParaAccion(tx, session.tenantId, input.id);
    if (!lote) throw new NotFoundError("El lote de archivo no existe.");
    if (!puedeRegistrarDestruccion(lote.estado)) {
      throw new DomainError("Ese lote no está en condiciones de registrar la destrucción: tiene que tener la destrucción autorizada.");
    }
    if (!lote.fechaAutorizacion) {
      // Defensive guard despite INV-D02 requiring fecha_autorizacion before DESTRUCCION_AUTORIZADA.
      throw new DomainError("El lote no tiene fecha de autorización registrada.");
    }

    const jornadaActual = await jornadaActualTenant(tx, session.tenantId);
    const validacion = validarRegistroDestruccion({ fechaDestruccion: input.fechaDestruccion, fechaAutorizacion: lote.fechaAutorizacion, jornadaActual });
    if (!validacion.ok) {
      throw new DomainError(validacion.error);
    }

    try {
      await registrarDestruccionDb(tx, session.tenantId, input.id, { fechaDestruccion: input.fechaDestruccion });
    } catch (e) {
      const mapped = mapDbError(e);
      if (mapped instanceof InvariantViolationError) {
        throw new DomainError(mensajeParaInvarianteArchivo(mapped.invariantCode), { cause: mapped });
      }
      throw mapped;
    }

    return {
      output: { id: input.id },
      audit: {
        entidadId: input.id,
        valorAnterior: { estado: "DESTRUCCION_AUTORIZADA" },
        valorNuevo: { estado: "DESTRUIDO", fechaDestruccion: input.fechaDestruccion },
        motivo: "Destrucción de las recetas en PAPEL de este lote. Los registros digitales (recetas, asientos, adjuntos) se conservan sin cambios.",
      },
    };
  },
});

export async function registrarDestruccion(input: RegistrarDestruccionInput, options?: ExecuteOptions): Promise<{ id: string }> {
  const passwordOk = await verificarPasswordDestruccionCommand.execute({ password: input.password }, options);
  if (!passwordOk.ok) {
    throw new DomainError(passwordOk.message);
  }
  return registrarDestruccionInternalCommand.execute({ id: input.id, fechaDestruccion: input.fechaDestruccion }, options);
}
