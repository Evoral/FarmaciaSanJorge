/**
 * Locks consumed partidas before reading free balance (reservas use the same lock);
 * elaboration seats for controlled drogas are not defined yet, so active contralor
 * rejects them cleanly before INV-L08.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { positiveDecimalString, uuid } from "@/shared/validation";
import { formulasDeDrogasEnTx } from "@/modules/drogas/application/formula-de-droga";
import { MENSAJE_CONTRALOR_ELABORACION, NOMBRE_LOTE_MAX, codigoLoteElaborado, prefijoLoteElaborado, validarElaboracion } from "../domain/elaboracion-lote";
import { existePartidaLote } from "../infrastructure/ingreso-repository";
import { getFechaActivacionContralor, jornadaActualTenant } from "../infrastructure/referencias-repository";
import {
  contarLotesConPrefijo,
  getDrogaProducida,
  getPartidasParaElaborar,
  insertLoteElaborado,
  lockNumeracionLotesElaborados,
  lockPartidasParaElaborar,
} from "../infrastructure/elaboracion-lote-repository";

const elaborarLoteInput = z.object({
  tipo: z.enum(["DILUCION", "FORMULA"]),
  drogaProducidaId: uuid,
  formulaId: uuid.optional(),
  cantidadProducida: positiveDecimalString,
  nombre: z.string().trim().min(1, "Indicá el nombre del lote.").max(NOMBRE_LOTE_MAX, `El nombre admite hasta ${NOMBRE_LOTE_MAX} caracteres.`),
  aspecto: z.string().trim().max(NOMBRE_LOTE_MAX, `El aspecto admite hasta ${NOMBRE_LOTE_MAX} caracteres.`).optional(),
  observacion: z.string().trim().max(500).optional(),
  consumos: z
    .array(z.object({ partidaId: uuid, cantidad: positiveDecimalString }))
    .min(1, "Indicá al menos un lote a consumir.")
    .max(50, "Una elaboración admite hasta 50 lotes."),
});

export interface ElaborarLoteInput {
  tipo: "DILUCION" | "FORMULA";
  drogaProducidaId: string;
  formulaId?: string;
  cantidadProducida: string;
  nombre: string;
  aspecto?: string;
  observacion?: string;
  consumos: { partidaId: string; cantidad: string }[];
}

export const elaborarLoteCommand = defineCommand({
  name: "stock.lote.elaborar",
  permiso: "stock.lote.elaborar",
  input: elaborarLoteInput,
  audit: { entidad: "partida", accion: TipoAccion.CREAR },
  handler: async ({ tx, session, input }) => {
    const tenantId = session.tenantId;
    const droga = await getDrogaProducida(tx, tenantId, input.drogaProducidaId);
    if (!droga) throw new NotFoundError("Droga no encontrada.");
    if (droga.deBaja) throw new DomainError(`${droga.nombre} está dada de baja: no se pueden elaborar lotes.`, { fields: ["drogaProducidaId"] });

    if (input.formulaId) {
      if (input.tipo === "DILUCION") throw new DomainError("Una dilución no se elabora desde una fórmula.");
      const formula = (await formulasDeDrogasEnTx(tx, tenantId, [droga.id])).get(droga.id);
      if (formula?.id !== input.formulaId) throw new DomainError("La fórmula no corresponde a la droga: recargá la página.");
    }

    const partidaIds = [...new Set(input.consumos.map((c) => c.partidaId))];
    const bloqueadas = await lockPartidasParaElaborar(tx, tenantId, partidaIds);
    if (bloqueadas.length !== partidaIds.length) throw new NotFoundError("Uno de los lotes ya no existe: recargá la página.");
    const partidas = new Map((await getPartidasParaElaborar(tx, tenantId, partidaIds)).map((p) => [p.id, p]));

    const controlada = droga.tipoControl !== "NINGUNO" || [...partidas.values()].some((p) => p.drogaTipoControl !== "NINGUNO");
    if (controlada && (await getFechaActivacionContralor(tx, tenantId)) !== null) throw new DomainError(MENSAJE_CONTRALOR_ELABORACION);

    const jornada = await jornadaActualTenant(tx, tenantId);
    const consumos = input.consumos.map((c) => {
      const p = partidas.get(c.partidaId)!;
      return {
        partidaId: p.id,
        lote: p.lote,
        drogaId: p.drogaId,
        drogaNombre: p.drogaNombre,
        cantidad: c.cantidad,
        cantidadDisponible: p.cantidadDisponible,
        costoUnitario: p.costoUnitario,
        potenciaDeclarada: p.potenciaDeclarada,
        actividadDeclarada: p.actividadDeclarada,
        fechaVencimiento: p.fechaVencimiento,
        drogaClase: p.drogaClase,
      };
    });
    const lote = validarElaboracion({
      tipo: input.tipo,
      drogaProducidaId: droga.id,
      drogaProducidaRequiereVencimiento: droga.clase === "DROGA",
      cantidadProducida: input.cantidadProducida,
      consumos,
      jornada,
    });

    // EL9: the tipo's next free correlative (a lot typed by hand with the same code is skipped).
    await lockNumeracionLotesElaborados(tx, tenantId);
    let usados = await contarLotesConPrefijo(tx, tenantId, prefijoLoteElaborado(input.tipo));
    let codigo = codigoLoteElaborado(input.tipo, usados);
    while (await existePartidaLote(tx, tenantId, droga.id, null, codigo)) codigo = codigoLoteElaborado(input.tipo, ++usados);

    const { partidaId, elaboracionLoteId } = await insertLoteElaborado(tx, {
      tenantId,
      tipo: input.tipo,
      drogaId: droga.id,
      formulaId: input.formulaId ?? null,
      lote: codigo,
      cantidadProducida: input.cantidadProducida.toString(),
      costoUnitario: lote.costoUnitario.toString(),
      potenciaDeclarada: lote.potenciaDeclarada?.toString() ?? null,
      actividadDeclarada: lote.actividadDeclarada?.toString() ?? null,
      fechaVencimiento: lote.fechaVencimiento,
      nombre: input.nombre,
      aspecto: input.aspecto || null,
      observacion: input.observacion ?? null,
      usuarioId: session.usuario.id,
      consumos: consumos.map((c) => ({ partidaId: c.partidaId, cantidad: c.cantidad.toString() })),
    });

    return {
      output: { partidaId },
      audit: {
        entidadId: partidaId,
        valorNuevo: {
          origen: "ELABORACION_PROPIA",
          elaboracionLoteId,
          tipo: input.tipo,
          droga: droga.nombre,
          lote: codigo,
          nombre: input.nombre,
          aspecto: input.aspecto || null,
          cantidadProducida: `${input.cantidadProducida.toString()} ${droga.unidadBaseSimbolo}`,
          potenciaDeclarada: lote.potenciaDeclarada?.toString() ?? null,
          actividadDeclarada: lote.actividadDeclarada?.toString() ?? null,
          costoUnitario: lote.costoUnitario.toString(),
          fechaVencimiento: lote.fechaVencimiento,
          consumos: consumos.map((c) => ({ droga: c.drogaNombre, lote: c.lote, cantidad: c.cantidad.toString() })),
        },
      },
    };
  },
});

export async function elaborarLote(input: ElaborarLoteInput): Promise<{ partidaId: string }> {
  return elaborarLoteCommand.execute(input);
}
