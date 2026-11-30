/**
 * INSERT-only: a designation is never edited in place, only ceased.
 * DB triggers/constraints enforce `INV-DT-001` (role), `INV-DT-002` (no overlapping TITULAR), and `INV-DT-005` (ACTIVO).
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { fechaIso, uuid, nonEmptyString } from "@/shared/validation";
import { CARACTERES_DESIGNACION } from "../domain/designacion";
import { insertDesignacion, getUsuarioParaDesignar } from "../infrastructure/designacion-repository";

export const designarDirectorTecnicoInput = z.object({
  usuarioId: uuid,
  caracter: z.enum(CARACTERES_DESIGNACION),
  matricula: nonEmptyString,
  expedienteDesignacion: z.string().trim().max(200).optional(),
  vigenteDesde: fechaIso,
});

export type DesignarDirectorTecnicoInput = z.infer<typeof designarDirectorTecnicoInput>;

export interface DesignarDirectorTecnicoResult {
  designacionId: string;
}

export const designarDirectorTecnicoCommand = defineCommand({
  name: "dt.designar",
  permiso: "dt.designar",
  input: designarDirectorTecnicoInput,
  audit: { entidad: "designacion_director_tecnico", accion: TipoAccion.CREAR },
  handler: async ({ tx, session, input }) => {
    // Fresh in-tx UX pre-check (picker list can be stale); DB trigger INV-DT-005 is authoritative.
    const usuario = await getUsuarioParaDesignar(tx, session.tenantId, input.usuarioId);
    if (usuario === null) throw new NotFoundError("Usuario no encontrado.");
    if (usuario.estado !== "ACTIVO") {
      throw new DomainError("Solo se puede designar como Director Técnico a un usuario ACTIVO.");
    }

    const nueva = await insertDesignacion(tx, {
      tenantId: session.tenantId,
      usuarioId: input.usuarioId,
      caracter: input.caracter,
      matricula: input.matricula,
      expedienteDesignacion: input.expedienteDesignacion ?? null,
      vigenteDesde: input.vigenteDesde,
      registradoPorId: session.usuario.id,
    });

    return {
      output: { designacionId: nueva.id },
      audit: {
        entidadId: nueva.id,
        valorNuevo: {
          usuarioId: input.usuarioId,
          usuario: `${usuario.nombre} ${usuario.apellido}`,
          caracter: input.caracter,
          matricula: input.matricula,
          expedienteDesignacion: input.expedienteDesignacion ?? null,
          vigenteDesde: input.vigenteDesde,
        },
      },
    };
  },
});

export async function designarDirectorTecnico(input: DesignarDirectorTecnicoInput): Promise<DesignarDirectorTecnicoResult> {
  return designarDirectorTecnicoCommand.execute(input);
}
