/**
 * Per-ítem confirmation from stock reservas (openspec/specs/reserva-stock-preparacion/spec.md R5/R13).
 * Revalidates balances over the reserved partidas (never re-plans); on failure the tx rolls back and preserves the reserva.
 * Not a standalone use case so no endpoint can confirm a single ítem outside the receta's batch asiento.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { dec } from "@/shared/decimal";
import { confirmarPreparacionEnTx, type ConfirmacionDeItem, type LineaReservada } from "./confirmar-preparacion";
import type { TipoVencimientoPreparado } from "../domain/vencimiento";
import type { ReservaDePreparacion } from "../infrastructure/preparacion-repository";

export async function confirmarDesdeReservasEnTx(
  tx: Prisma.TransactionClient,
  session: AuthenticatedSession,
  preparacionId: string,
  reservas: readonly ReservaDePreparacion[],
  tipoVencimiento: TipoVencimientoPreparado,
): Promise<ConfirmacionDeItem> {
  return confirmarPreparacionEnTx(tx, session, { preparacionId, seleccion: { modo: "reservada", lineas: lineasDesdeReservas(reservas) }, tipoVencimiento });
}

export function lineasDesdeReservas(reservas: readonly ReservaDePreparacion[]): LineaReservada[] {
  const porLinea = new Map<string, LineaReservada>();
  for (const reserva of reservas) {
    const linea = porLinea.get(reserva.lineaPesajeId);
    if (linea) {
      linea.partidaIds.push(reserva.partidaId);
      continue;
    }
    porLinea.set(reserva.lineaPesajeId, {
      lineaPesajeId: reserva.lineaPesajeId,
      partidaIds: [reserva.partidaId],
      cantidadManual: reserva.cantidadManual ? dec(reserva.cantidadManual) : undefined,
      equivalenciaManual: reserva.equivalenciaManual,
      motivoAperturaAdicional: reserva.motivoAperturaAdicional ?? undefined,
      cantidadReal: reserva.cantidadReal ? dec(reserva.cantidadReal) : undefined,
      pesadaAutorizadaPorId: reserva.pesadaAutorizadaPorId ?? undefined,
    });
  }
  return [...porLinea.values()];
}
