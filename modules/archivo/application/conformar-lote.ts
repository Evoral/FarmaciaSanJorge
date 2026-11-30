/**
 * `conformarLote` recomputes eligible recetas server-side inside the transaction (never trusts client-supplied IDs).
 * Derives `incluyeControladas` before inserting the lote (`INV-ARC-007` DB trigger is defense in depth).
 */
import { z } from "zod";
import { defineCommand, defineQuery, TipoAccion } from "@/shared/usecase";
import type { ExecuteOptions } from "@/shared/usecase";
import { DomainError, InvariantViolationError, mapDbError } from "@/shared/errors";
import { esRecetaElegibleParaArchivo } from "../domain/lote-archivo";
import { listRecetasElegiblesInput, conformarLoteInput, type ListRecetasElegiblesInputRaw } from "../domain/filtros";
import { mensajeParaInvarianteArchivo } from "../domain/mensajes-invariantes";
import {
  listRecetasElegibles,
  listRecetasElegiblesPagina,
  lockRecetasParaArchivo,
  recheckRecetasElegibles,
  derivarIncluyeControladas,
  insertLote,
  asignarRecetasALote,
  type RecetaElegibleRow,
} from "../infrastructure/archivo-repository";

export interface RecetaElegibleItem {
  id: string;
  numeroInterno: string;
  pacienteNombre: string;
  pacienteApellido: string;
  estado: "ENTREGADA" | "ANULADA" | "RETIRO_VENCIDO";
  origen: "PRESENCIAL" | "DIGITAL_PDF" | "DIGITAL_FOTO";
  fechaIngreso: string;
}

export interface RecetasElegiblesPagina {
  items: RecetaElegibleItem[];
  /** Total eligible recetas in the period, not just this page. */
  total: number;
}

/** Preview only; `conformarLote` re-reads the full eligible set server-side. */
export const listRecetasElegiblesArchivoQuery = defineQuery({
  name: "archivo.lotes.recetasElegibles",
  permiso: "archivo.lotes.gestionar",
  input: listRecetasElegiblesInput,
  handler: async ({ tx, session, input }): Promise<RecetasElegiblesPagina> => {
    const { items, total } = await listRecetasElegiblesPagina(tx, session.tenantId, input.periodoDesde, input.periodoHasta, input.page, input.pageSize);
    // Re-assert pure domain eligibility on top of the SQL filter.
    return {
      items: items.filter((r) =>
        esRecetaElegibleParaArchivo(
          { estado: r.estado, origen: r.origen, loteArchivoId: null, fechaIngreso: r.fechaIngreso },
          input.periodoDesde,
          input.periodoHasta,
        ),
      ),
      total,
    };
  },
});

export async function listRecetasElegiblesArchivo(input: ListRecetasElegiblesInputRaw): Promise<RecetasElegiblesPagina> {
  return listRecetasElegiblesArchivoQuery.execute(input);
}

export interface LoteConformadoOutput {
  id: string;
  numero: string;
  cantidadRecetas: number;
  incluyeControladas: boolean;
}

export const conformarLoteCommand = defineCommand({
  name: "archivo.lotes.conformar",
  permiso: "archivo.lotes.gestionar",
  input: conformarLoteInput,
  audit: { entidad: "lote_archivo_recetas", accion: TipoAccion.CREAR },
  handler: async ({ tx, session, input }) => {
    const elegibles: RecetaElegibleRow[] = await listRecetasElegibles(tx, session.tenantId, input.periodoDesde, input.periodoHasta);
    if (elegibles.length === 0) {
      throw new DomainError("No hay recetas elegibles para archivar en ese período.");
    }
    const recetaIds = elegibles.map((r) => r.id);

    const lockedCount = await lockRecetasParaArchivo(tx, session.tenantId, recetaIds);
    if (lockedCount !== recetaIds.length) {
      throw new DomainError("Alguna de las recetas elegibles cambió de estado justo ahora. Volvé a intentarlo.");
    }

    // Re-check after locking: a concurrent tx may have assigned a receta to another lote before the lock.
    const stillEligibleIds = await recheckRecetasElegibles(tx, session.tenantId, recetaIds);
    if (stillEligibleIds.length !== recetaIds.length) {
      throw new DomainError("Algunas recetas ya fueron asignadas a otro lote; vuelva a generar la propuesta.");
    }

    const incluyeControladas = await derivarIncluyeControladas(tx, session.tenantId, recetaIds);

    try {
      const lote = await insertLote(tx, {
        tenantId: session.tenantId,
        periodoDesde: input.periodoDesde,
        periodoHasta: input.periodoHasta,
        ubicacion: input.ubicacion,
        incluyeControladas,
        registradoPorId: session.usuario.id,
        recetaIds,
      });
      await asignarRecetasALote(tx, session.tenantId, lote.id, recetaIds);

      const output: LoteConformadoOutput = {
        id: lote.id,
        numero: lote.numero,
        cantidadRecetas: recetaIds.length,
        incluyeControladas,
      };
      return {
        output,
        audit: {
          entidadId: lote.id,
          valorNuevo: { numero: lote.numero, periodoDesde: input.periodoDesde, periodoHasta: input.periodoHasta, ubicacion: input.ubicacion, incluyeControladas, cantidadRecetas: recetaIds.length },
        },
      };
    } catch (e) {
      // Map DB invariant rejections (e.g. INV-ARC-007 on a race) to a DomainError.
      const mapped = mapDbError(e);
      if (mapped instanceof InvariantViolationError) {
        throw new DomainError(mensajeParaInvarianteArchivo(mapped.invariantCode), { cause: mapped });
      }
      throw mapped;
    }
  },
});

export async function conformarLote(input: z.infer<typeof conformarLoteInput>, options?: ExecuteOptions): Promise<LoteConformadoOutput> {
  return conformarLoteCommand.execute(input, options);
}
