/**
 * Cese sets `vigente_hasta` + `motivo_cese` once; the row is never edited or deleted (audited as `BAJA`).
 * DB triggers enforce `INV-DT-003` (immutable once set) and `INV-DT-004` (cannot shorten past a signed `cierre_diario`).
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { fechaIso, uuid, nonEmptyString } from "@/shared/validation";
import { validarRangoVigencia } from "../domain/designacion";
import { getDesignacionParaCese, cesarDesignacion as cesarDesignacionRepo } from "../infrastructure/designacion-repository";

export const cesarDesignacionInput = z.object({
  designacionId: uuid,
  vigenteHasta: fechaIso,
  motivoCese: nonEmptyString,
});

export type CesarDesignacionInput = z.infer<typeof cesarDesignacionInput>;

export interface CesarDesignacionResult {
  designacionId: string;
}

export const cesarDesignacionCommand = defineCommand({
  name: "dt.cesar",
  permiso: "dt.cesar",
  input: cesarDesignacionInput,
  audit: { entidad: "designacion_director_tecnico", accion: TipoAccion.BAJA },
  handler: async ({ tx, session, input }) => {
    const actual = await getDesignacionParaCese(tx, session.tenantId, input.designacionId);
    if (!actual) throw new NotFoundError("Designación no encontrada.");

    if (actual.vigenteHasta !== null) {
      throw new DomainError("Esta designación ya tiene un cese registrado; el cese es definitivo y no puede modificarse.");
    }

    // UX pre-check mirroring DB constraint designacion_dt_vigencia_check.
    const vigenteDesdeIso = actual.vigenteDesde.toISOString().slice(0, 10);
    const rangoError = validarRangoVigencia(vigenteDesdeIso, input.vigenteHasta);
    if (rangoError) {
      throw new DomainError(rangoError);
    }

    await cesarDesignacionRepo(tx, {
      tenantId: session.tenantId,
      designacionId: input.designacionId,
      vigenteHasta: input.vigenteHasta,
      motivoCese: input.motivoCese,
    });

    return {
      output: { designacionId: input.designacionId },
      audit: {
        entidadId: input.designacionId,
        motivo: input.motivoCese,
        valorAnterior: { vigenteHasta: null },
        valorNuevo: { vigenteHasta: input.vigenteHasta, motivoCese: input.motivoCese },
      },
    };
  },
});

export async function cesarDesignacion(input: CesarDesignacionInput): Promise<CesarDesignacionResult> {
  return cesarDesignacionCommand.execute(input);
}
