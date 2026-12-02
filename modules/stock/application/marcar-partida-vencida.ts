/**
 * openspec/specs/reanalisis-partida/spec.md.
 * Internal command stays unexported so DT password verification always runs in its own tx first.
 */
import { defineCommand, TipoAccion } from "@/shared/usecase";
import type { ExecuteOptions } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { dec } from "@/shared/decimal";
import {
  MENSAJES_RECHAZO_MARCAR_VENCIDA,
  OBSERVACION_MARCAR_VENCIDA,
  marcarVencidaCampos,
  observacionLoteElaboradoVencido,
  rechazoMarcarVencida,
} from "../domain/vencimiento-partida";
import { getPartidaParaAccion, lockPartidaParaAccion } from "../infrastructure/partida-repository";
import { jornadaActualTenant } from "../infrastructure/referencias-repository";
import { esDtVigenteHoy } from "../infrastructure/co-firma-repository";
import { lotesElaboradosConSaldo } from "../infrastructure/elaboracion-lote-repository";
import { registrarAjusteEnTx } from "./registrar-ajuste";
import { verificarPasswordDtPartidaCommand } from "./verificar-password-dt-partida";

const marcarVencidaInternalInput = marcarVencidaCampos.extend({ partidaId: uuid });

export interface MarcarPartidaVencidaInput {
  partidaId: string;
  observacion?: string;
  password: string;
}

function fechaIso(fecha: Date | null): string | null {
  return fecha ? fecha.toISOString().slice(0, 10) : null;
}

const marcarPartidaVencidaInternalCommand = defineCommand({
  name: "stock.partida.marcarVencida",
  permiso: "stock.ajuste.autorizar",
  input: marcarVencidaInternalInput,
  audit: { entidad: "movimiento_stock", accion: TipoAccion.CREAR },
  handler: async ({ tx, session, input }) => {
    if (!(await lockPartidaParaAccion(tx, session.tenantId, input.partidaId))) throw new NotFoundError("Partida no encontrada.");
    const partida = await getPartidaParaAccion(tx, session.tenantId, input.partidaId);
    if (!partida) throw new NotFoundError("Partida no encontrada.");

    if (!(await esDtVigenteHoy(tx, session.tenantId, session.usuario.id))) {
      throw new DomainError("Solo el Director Técnico vigente (titular o suplente) puede marcar una partida como vencida.");
    }

    const saldo = dec(partida.cantidadDisponible);
    const lotesElaborados = await lotesElaboradosConSaldo(tx, session.tenantId, partida.id);
    const rechazo = rechazoMarcarVencida(
      {
        drogaClase: partida.drogaClase,
        tieneSaldo: saldo.greaterThan(0),
        fechaVencimientoVigente: fechaIso(partida.fechaVencimientoVigente),
        sigueASusDrogas: false,
        lotesElaboradosConSaldo: lotesElaborados.length > 0,
      },
      await jornadaActualTenant(tx, session.tenantId),
    );
    if (rechazo) throw new DomainError(MENSAJES_RECHAZO_MARCAR_VENCIDA[rechazo]);

    const ajustes: Awaited<ReturnType<typeof registrarAjusteEnTx>>[] = [];
    if (saldo.greaterThan(0)) {
      ajustes.push(
        await registrarAjusteEnTx(tx, session, {
          partidaId: partida.id,
          cantidad: saldo,
          motivoAjuste: "VENCIMIENTO",
          observacion: input.observacion ?? OBSERVACION_MARCAR_VENCIDA,
          autorizadoPorId: session.usuario.id,
        }),
      );
    }
    const lotesDescartados: string[] = [];
    for (const id of lotesElaborados) {
      await lockPartidaParaAccion(tx, session.tenantId, id);
      const lote = await getPartidaParaAccion(tx, session.tenantId, id);
      if (!lote || !dec(lote.cantidadDisponible).greaterThan(0)) continue;
      ajustes.push(
        await registrarAjusteEnTx(tx, session, {
          partidaId: lote.id,
          cantidad: dec(lote.cantidadDisponible),
          motivoAjuste: "VENCIMIENTO",
          observacion: observacionLoteElaboradoVencido(partida.lote),
          autorizadoPorId: session.usuario.id,
        }),
      );
      lotesDescartados.push(lote.lote);
    }
    const ajuste = ajustes[0];
    if (!ajuste) throw new DomainError(MENSAJES_RECHAZO_MARCAR_VENCIDA.SIN_SALDO);

    return {
      output: { id: ajuste.id },
      audit: {
        entidadId: ajuste.id,
        motivo: "Partida marcada como vencida por el Director Técnico.",
        valorNuevo: {
          ...ajuste.valorNuevo,
          fechaVencimientoVigente: fechaIso(partida.fechaVencimientoVigente),
          ...(lotesDescartados.length > 0 ? { lotesElaboradosDescartados: lotesDescartados } : {}),
        },
        autorizadoPorId: session.usuario.id,
      },
    };
  },
});

export async function marcarPartidaVencida(input: MarcarPartidaVencidaInput, options?: ExecuteOptions): Promise<{ id: string }> {
  const verificacion = await verificarPasswordDtPartidaCommand.execute({ password: input.password }, options);
  if (!verificacion.ok) throw new DomainError(verificacion.message, { fields: ["password"] });
  return marcarPartidaVencidaInternalCommand.execute({ partidaId: input.partidaId, observacion: input.observacion }, options);
}
