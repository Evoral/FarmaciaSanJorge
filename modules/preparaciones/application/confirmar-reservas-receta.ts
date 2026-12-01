/**
 * Confirms all reserved ítems of a receta in one transaction, writes the single libro recetario asiento,
 * and generates each ítem's etiqueta (openspec/specs/reserva-stock-preparacion/spec.md R13, libro-recetario-y-contralor).
 *
 * Lock order: preparaciones (id order) -> receta -> partidas (id order) BEFORE the asiento insert,
 * which locks the libro's counter row until commit (acquiring partida locks while holding the counter could deadlock).
 * Refuses if a new INICIADA preparación appeared after step 1 rather than inverting the lock order.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { authorize } from "@/shared/auth/authorize";
import { AppError, DomainError, NotFoundError, userMessageFor } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { estadoItemToma, itemsSinReserva, mensajeItemsSinReserva, type EstadoItemToma } from "../domain/toma";
import { TIPOS_VENCIMIENTO_PREPARADO, TIPO_VENCIMIENTO_DEFAULT, type TipoVencimientoPreparado } from "../domain/vencimiento";
import { confirmarDesdeReservasEnTx } from "./confirmar-desde-reservas";
import { registrarAsientoRecetaEnTx, type ItemParaAsiento } from "./registrar-asiento-receta";
import { generarEtiquetaEnTx } from "./generar-etiqueta";
import {
  listItemIdsDeReceta,
  listPreparacionesVivasDeItems,
  lockPreparacionesParaAccion,
  lockRecetaParaTransicion,
} from "../infrastructure/preparacion-repository";
import type { RecetaContextoAsiento } from "../infrastructure/asiento-repository";
import { lockPartidasParaConfirmacion } from "../infrastructure/confirmacion-repository";
import { listReservasDePreparacion, listReservasSinLinea, type ReservaDePreparacion } from "../infrastructure/reserva-repository";

/** Per-preparación tipo (openspec/specs/vencimiento-preparado/spec.md R10); missing defaults to `ESTANDAR`. */
const confirmarReservasRecetaInput = z.object({
  recetaId: uuid,
  tiposVencimiento: z.record(uuid, z.enum(TIPOS_VENCIMIENTO_PREPARADO)).default({}),
  incluirExcipientes: z.boolean().optional(),
});

export interface EtiquetaDeRecetaConfirmada {
  preparacionId: string;
  etiquetaId: string;
}

export interface RecetaConfirmada {
  asientoId: string;
  numeroCorrelativo: string;
  etiquetas: EtiquetaDeRecetaConfirmada[];
}

const CODIGOS_DEL_ITEM: ReadonlySet<string> = new Set(["DOMAIN_ERROR", "NOT_FOUND", "CONFLICT", "INVARIANT_VIOLATION", "VALIDATION_ERROR"]);

function conNumeroDeItem(error: unknown, numero: number): unknown {
  if (!(error instanceof AppError) || !CODIGOS_DEL_ITEM.has(error.code)) return error;
  return new DomainError(`Ítem ${numero}: ${userMessageFor(error, "no se pudo confirmar.")}`, { cause: error });
}

export const confirmarReservasRecetaCommand = defineCommand({
  name: "preparaciones.confirmarReservasReceta",
  permiso: "preparaciones.confirmar",
  input: confirmarReservasRecetaInput,
  audit: { entidad: "receta", accion: TipoAccion.CONFIRMAR },
  handler: async ({ tx, session, input }) => {
    // The pipeline checks one permiso: the etiquetas need their own.
    authorize(session, "etiquetas.generar");

    const itemIds = await listItemIdsDeReceta(tx, session.tenantId, input.recetaId);
    if (!itemIds) throw new NotFoundError("Receta no encontrada.");

    const candidatas = (await listPreparacionesVivasDeItems(tx, session.tenantId, itemIds)).filter((p) => p.estado === "INICIADA");
    const bloqueadas = new Set(await lockPreparacionesParaAccion(tx, session.tenantId, candidatas.map((p) => p.id)));
    await lockRecetaParaTransicion(tx, session.tenantId, input.recetaId);

    // Re-read under the locks: a candidate confirmed or released meanwhile is no longer INICIADA.
    const vivas = await listPreparacionesVivasDeItems(tx, session.tenantId, itemIds);
    if (vivas.some((p) => p.estado === "INICIADA" && !bloqueadas.has(p.id))) {
      throw new DomainError("Se reservó el stock de un ítem de esta receta mientras se confirmaba: volvé a intentar.");
    }
    const aConfirmar: { numero: number; preparacionId: string; reservas: ReservaDePreparacion[] }[] = [];
    const estados: EstadoItemToma[] = [];
    for (const [indice, itemId] of itemIds.entries()) {
      const viva = vivas.find((p) => p.itemRecetaId === itemId && p.estado === "CONFIRMADA") ?? vivas.find((p) => p.itemRecetaId === itemId);
      const reservas = viva?.estado === "INICIADA" ? await listReservasDePreparacion(tx, session.tenantId, viva.id) : [];
      estados.push(estadoItemToma(viva ? { estado: viva.estado === "CONFIRMADA" ? "CONFIRMADA" : "INICIADA", reservas } : null));
      if (viva && viva.estado === "INICIADA" && reservas.length > 0) aConfirmar.push({ numero: indice + 1, preparacionId: viva.id, reservas });
    }
    const sinReserva = itemsSinReserva(estados);
    if (sinReserva.length > 0) throw new DomainError(mensajeItemsSinReserva(sinReserva));
    if (aConfirmar.length === 0) throw new DomainError("Todos los ítems de esta receta ya están confirmados.");

    // Include excipiente/insumos partidas (sin línea) in the same statement to preserve lock order.
    const partidasSinLinea: string[] = [];
    for (const { preparacionId } of aConfirmar) partidasSinLinea.push(...(await listReservasSinLinea(tx, session.tenantId, preparacionId)).map((r) => r.partidaId));
    await lockPartidasParaConfirmacion(tx, session.tenantId, [...new Set([...aConfirmar.flatMap((c) => c.reservas.map((r) => r.partidaId)), ...partidasSinLinea])]);

    const items: ItemParaAsiento[] = [];
    const vencimientos = new Map<string, { fechaVencimiento: string; tipoVencimiento: string }>();
    let contexto: RecetaContextoAsiento | null = null;
    for (const { numero, preparacionId, reservas } of aConfirmar) {
      try {
        const tipo = input.tiposVencimiento[preparacionId] ?? TIPO_VENCIMIENTO_DEFAULT;
        const confirmada = await confirmarDesdeReservasEnTx(tx, session, preparacionId, reservas, tipo);
        contexto ??= confirmada.contexto;
        items.push({ ...confirmada, numero, preparacionId });
        vencimientos.set(preparacionId, { fechaVencimiento: confirmada.fechaVencimiento, tipoVencimiento: confirmada.tipoVencimiento });
      } catch (error) {
        throw conNumeroDeItem(error, numero);
      }
    }
    if (!contexto) throw new DomainError("Todos los ítems de esta receta ya están confirmados.");

    const asiento = await registrarAsientoRecetaEnTx(tx, session, { contexto, items });
    const etiquetas: (EtiquetaDeRecetaConfirmada & { numero: number })[] = [];
    for (const { numero, preparacionId } of aConfirmar) {
      try {
        const etiqueta = await generarEtiquetaEnTx(tx, session.tenantId, preparacionId, input.incluirExcipientes);
        etiquetas.push({ numero, preparacionId, etiquetaId: etiqueta.id });
      } catch (error) {
        throw conNumeroDeItem(error, numero);
      }
    }

    return {
      output: { asientoId: asiento.id, numeroCorrelativo: asiento.numeroCorrelativo, etiquetas: etiquetas.map(({ preparacionId, etiquetaId }) => ({ preparacionId, etiquetaId })) },
      audit: {
        entidadId: input.recetaId,
        valorNuevo: {
          desdeReservaStock: true,
          asientoRecetarioId: asiento.id,
          asientoRecetario: `Nº ${asiento.numeroCorrelativo}`,
          numeroCorrelativo: asiento.numeroCorrelativo,
          ...(input.incluirExcipientes === undefined ? {} : { etiquetaConExcipientes: input.incluirExcipientes }),
          preparaciones: etiquetas.map((e) => ({
            item: e.numero,
            preparacionId: e.preparacionId,
            estado: "CONFIRMADA",
            ...vencimientos.get(e.preparacionId),
            etiquetaId: e.etiquetaId,
          })),
        },
      },
    };
  },
});

export async function confirmarReservasReceta(
  recetaId: string,
  tiposVencimiento: Record<string, TipoVencimientoPreparado> = {},
  incluirExcipientes?: boolean,
): Promise<RecetaConfirmada> {
  return confirmarReservasRecetaCommand.execute({ recetaId, tiposVencimiento, incluirExcipientes });
}
