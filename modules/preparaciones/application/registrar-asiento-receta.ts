/**
 * Writes the receta's single SISTEMA `asiento_recetario` and its `asiento_contralor` EGRESO rows
 * (openspec/specs/libro-recetario-y-contralor/spec.md) inside the caller's tx; correlativo and hash are DB-assigned.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { DomainError, InvariantViolationError, mapDbError } from "@/shared/errors";
import { formatearMedicoTexto, formatearPacienteTexto } from "../domain/preparacion";
import { ensamblarDetallesReceta, formatearFormulaReceta, preparacionesDelAsiento, type ItemDelAsiento } from "../domain/asiento-receta";
import {
  getAsientoSistemaDeReceta,
  insertAsientoContralorEgreso,
  insertAsientoRecetario,
  type RecetaContextoAsiento,
} from "../infrastructure/asiento-repository";
import { mensajeParaInvariante } from "../domain/mensajes-invariantes";
import type { EgresoControlado } from "./confirmar-preparacion";

export interface ItemParaAsiento extends ItemDelAsiento {
  egresosControlados: readonly EgresoControlado[];
}

export async function registrarAsientoRecetaEnTx(
  tx: Prisma.TransactionClient,
  session: AuthenticatedSession,
  input: { contexto: RecetaContextoAsiento; items: readonly ItemParaAsiento[] },
): Promise<{ id: string; numeroCorrelativo: string }> {
  const { contexto, items } = input;
  if (items.length === 0) throw new DomainError("No hay ítems confirmados para registrar en el libro recetario.");

  const existente = await getAsientoSistemaDeReceta(tx, session.tenantId, contexto.recetaId);
  if (existente) {
    throw new DomainError(`Esta receta ya está registrada en el libro recetario (asiento Nº ${existente.numeroCorrelativo}): no se puede registrar otro asiento.`);
  }

  try {
    const asiento = await insertAsientoRecetario(tx, {
      tenantId: session.tenantId,
      recetaId: contexto.recetaId,
      preparaciones: preparacionesDelAsiento(items),
      pacienteTexto: formatearPacienteTexto(contexto.pacienteNombre, contexto.pacienteApellido),
      medicoTexto: formatearMedicoTexto(contexto.medicoNombre, contexto.medicoApellido, contexto.medicoMatricula),
      formulaTexto: formatearFormulaReceta(items),
      registradoPorId: session.usuario.id,
      detalles: ensamblarDetallesReceta(items),
    });

    for (const item of [...items].sort((a, b) => a.numero - b.numero)) {
      for (const egreso of item.egresosControlados) {
        await insertAsientoContralorEgreso(tx, {
          tenantId: session.tenantId,
          drogaId: egreso.drogaId,
          drogaDescripcion: egreso.drogaNombre,
          cantidad: egreso.cantidad,
          unidadMedidaId: egreso.unidadBaseId,
          movimientoStockId: egreso.movimientoId,
          asientoRecetarioId: asiento.id,
          registradoPorId: session.usuario.id,
        });
      }
    }

    return asiento;
  } catch (e) {
    // Avoids circular import with confirmar-preparacion.ts.
    const mapped = mapDbError(e);
    throw mapped instanceof InvariantViolationError ? new DomainError(mensajeParaInvariante(mapped.invariantCode), { cause: mapped }) : mapped;
  }
}
