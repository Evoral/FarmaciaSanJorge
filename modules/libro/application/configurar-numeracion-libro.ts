/**
 * Sets the first number of a libro (INV-L26, openspec/specs/libro-recetario-y-contralor/spec.md "Numeración inicial").
 * Allowed until the first signed cierre; renumbers existing asientos and recomputes the hash chain in the DB.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { AUTH_POLICY } from "@/shared/auth/policy";
import { DomainError, InvariantViolationError, mapDbError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { etiquetaLibro } from "../domain/integridad";
import { mensajeParaInvarianteNumeracion } from "../domain/mensajes-invariantes";
import { NUMERO_INICIAL_MAXIMO, parseNumeroInicial } from "../domain/numeracion";
import { configurarNumeracionDb, listNumeracionLibros } from "../infrastructure/numeracion-repository";
import { verificarCadenaLibro } from "../infrastructure/asiento-repository";

const configurarNumeracionLibroInput = z.object({
  libroId: uuid,
  numeroInicial: z.string().refine((v) => parseNumeroInicial(v) !== null, `Ingresá un número entero entre 1 y ${NUMERO_INICIAL_MAXIMO.toLocaleString("es-AR")}.`),
});

export interface NumeracionConfigurada {
  libro: string;
  numeroInicial: string;
  numeroInicialAnterior: string;
  asientosRenumerados: number;
}

export const configurarNumeracionLibroCommand = defineCommand({
  name: "libro.numeracion.configurar",
  permiso: "libro.anulacion.autorizar",
  requireRecentReauth: { maxAgeMinutes: AUTH_POLICY.reauthWindowMinutes },
  input: configurarNumeracionLibroInput,
  audit: { entidad: "libro_rubricado", accion: TipoAccion.MODIFICAR },
  handler: async ({ tx, session, input }) => {
    const numeroInicial = (parseNumeroInicial(input.numeroInicial) ?? BigInt(1)).toString();
    const libro = (await listNumeracionLibros(tx, session.tenantId)).find((l) => l.libroId === input.libroId);
    if (!libro) throw new DomainError("El libro no existe o ya está cerrado.");
    if (libro.fijadaEnJornada !== null) throw new DomainError(mensajeParaInvarianteNumeracion("INV-L26"));
    if (libro.contralorManual) {
      throw new DomainError("Los libros contralor se llevan en forma manual: esta farmacia no activó el contralor digital, así que no hay numeración que configurar.");
    }
    if (libro.tieneReanclaje) {
      throw new DomainError("Este libro tiene un reanclaje de la cadena registrado: su numeración ya no se puede cambiar. Contactá a soporte.");
    }
    // Renumbering rehashes the whole chain: on a broken one it would hide the break (the DB refuses it too).
    const quiebre = await verificarCadenaLibro(tx, session.tenantId, input.libroId);
    if (quiebre !== null) {
      throw new DomainError(
        `Se rompió la integridad de ${etiquetaLibro(libro.tipo)} (asiento Nº ${quiebre}): su numeración no se puede cambiar. Revisá la sección Integridad y contactá a soporte.`,
      );
    }
    if (libro.numeroInicial === numeroInicial) {
      throw new DomainError(`${etiquetaLibro(libro.tipo)} ya empieza en el Nº ${numeroInicial}.`, { fields: ["numeroInicial"] });
    }

    try {
      const resultado = await configurarNumeracionDb(tx, { tenantId: session.tenantId, libroId: input.libroId, numeroInicial });
      const output: NumeracionConfigurada = {
        libro: etiquetaLibro(libro.tipo),
        numeroInicial,
        numeroInicialAnterior: resultado.numeroInicialAnterior,
        asientosRenumerados: resultado.asientosRenumerados,
      };
      return {
        output,
        audit: {
          entidadId: input.libroId,
          valorAnterior: { numeroInicial: resultado.numeroInicialAnterior },
          valorNuevo: { libro: libro.tipo, numeroInicial, asientosRenumerados: resultado.asientosRenumerados },
        },
      };
    } catch (e) {
      // Race past the pre-checks (a cierre signed meanwhile) surfaces as INV-L26 from the DB.
      const mapped = mapDbError(e);
      if (mapped instanceof InvariantViolationError) {
        throw new DomainError(mensajeParaInvarianteNumeracion(mapped.invariantCode), { cause: mapped });
      }
      throw mapped;
    }
  },
});

export async function configurarNumeracionLibro(input: z.input<typeof configurarNumeracionLibroInput>): Promise<NumeracionConfigurada> {
  return configurarNumeracionLibroCommand.execute(input);
}
