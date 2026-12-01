/**
 * Atomic confirmation of a preparación (`confirmarPreparacionEnTx`, shared with `confirmarReservasReceta`):
 * moves stock (`EGRESO_PREPARACION`), snapshots vencimiento, and returns libro data for `registrarAsientoRecetaEnTx`.
 *
 * Lock order: `preparacion -> receta -> partidas` (id-ordered in one statement).
 * Controlled-droga movimientos require an `asiento_contralor` (deferred DB constraint trigger), written with the
 * receta's single asiento. The legacy single path (`preparaciones.confirmar`) refuses if another ítem is not CONFIRMADA.
 * DB `INV-XXX` errors are mapped via `comoErrorDeDominio` before leaving the command.
 */
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { DomainError, NotFoundError, InvariantViolationError, mapDbError } from "@/shared/errors";
import { uuid, nonEmptyString, decimalString } from "@/shared/validation";
import { dec, type Decimal } from "@/shared/decimal";
import { ESTADOS_RECETA_EN_LABORATORIO } from "../domain/toma";
import { formatearFormulaPrescripcion } from "../domain/formula-prescripcion";
import { validarConfirmacionIndividual, type DetalleDeItem } from "../domain/asiento-receta";
import { mensajeParaInvariante } from "../domain/mensajes-invariantes";
import { calcularVencimientoPorTipo, TIPOS_VENCIMIENTO_PREPARADO, TIPO_VENCIMIENTO_DEFAULT, type TipoVencimientoPreparado } from "../domain/vencimiento";
import {
  lockPreparacionParaAccion,
  getPreparacionParaAccion,
  jornadaActualTenant,
  getMesesVencimientoPreparado,
  lockRecetaParaTransicion,
  getRecetaEstado,
  updateRecetaEstado,
  todosLosItemsConfirmados,
  getUltimaFichaDeItem,
  listItemIdsDeReceta,
  listPreparacionesVivasDeItems,
} from "../infrastructure/preparacion-repository";
import { getFechaActivacionContralor, getRecetaContextoAsiento, getItemPrescriptoDePreparacion } from "../infrastructure/asiento-repository";
import {
  existeCierreParaJornada,
  insertEgresoPreparacion,
  getDrogaTipoControl,
  updatePreparacionConfirmada,
  insertPesadaReal,
} from "../infrastructure/confirmacion-repository";
import { deleteReservasDePreparacion, listReservasDePreparacion } from "../infrastructure/reserva-repository";
import type { RecetaContextoAsiento } from "../infrastructure/asiento-repository";
import type { LineaParaPantalla } from "../infrastructure/confirmacion-repository";
import { planificarConsumoEnTx, type SeleccionDePartidas } from "./planificar-consumo";
import { registrarAsientoRecetaEnTx } from "./registrar-asiento-receta";
import { autorizacionDePesadaReal } from "./co-firma-pesada-real";
import { consumirExcipienteEnTx } from "./excipiente-preparacion";
import { consumirInsumosEnTx } from "./insumos-preparacion";

/** Per-línea user input (partidas are system-chosen except when candidates differ in purity, R25). */
export const lineaEntradaInput = z.object({
  lineaPesajeId: uuid,
  cantidadManual: decimalString.optional(),
  /** True when a `se_dosifica_en_ui` droga line is weighed manually due to missing equivalence. */
  equivalenciaManual: z.boolean().optional(),
  motivoAperturaAdicional: nonEmptyString.optional(),
  /** Required when candidate partidas differ in purity/activity (openspec/specs/reserva-stock-preparacion/spec.md R25). */
  partidaIds: z.array(uuid).optional(),
  /** Physical weighed quantity in the línea's unit (or unidadStock for ACTIVIDAD). Ignored for manual lines. */
  cantidadReal: decimalString.optional(),
});

export type LineaEntrada = z.infer<typeof lineaEntradaInput>;

export interface LineaEntradaInput {
  lineaPesajeId: string;
  cantidadManual?: string;
  equivalenciaManual?: boolean;
  motivoAperturaAdicional?: string;
  partidaIds?: string[];
  cantidadReal?: string;
}

/**
 * DT co-firma (openspec/specs/pesada-real/spec.md): set ONLY by public wrappers from `autorizacionDePesadaReal`,
 * never from client input. DB re-checks DT vigente.
 */
export const pesadaAutorizadaPorIdInput = uuid.optional();

/** Per-preparación tipo (openspec/specs/vencimiento-preparado/spec.md R10); defaults to `ESTANDAR`. */
export const tipoVencimientoInput = z.enum(TIPOS_VENCIMIENTO_PREPARADO).default(TIPO_VENCIMIENTO_DEFAULT);

export interface CoFirmaPesadaInput {
  dtUsuarioId?: string;
  dtPassword?: string;
}

const confirmarPreparacionInput = z.object({
  preparacionId: uuid,
  lineas: z.array(lineaEntradaInput).default([]),
  pesadaAutorizadaPorId: pesadaAutorizadaPorIdInput,
  tipoVencimiento: tipoVencimientoInput,
});

export interface ConfirmarPreparacionInput extends CoFirmaPesadaInput {
  preparacionId: string;
  lineas?: LineaEntradaInput[];
  tipoVencimiento?: TipoVencimientoPreparado;
}

/** Internal representation of a reserved línea; never client input. */
export interface LineaReservada {
  lineaPesajeId: string;
  partidaIds: string[];
  cantidadManual?: Decimal;
  equivalenciaManual?: boolean;
  motivoAperturaAdicional?: string;
  cantidadReal?: Decimal;
  pesadaAutorizadaPorId?: string;
}

export interface ConfirmacionResultado {
  id: string;
  asientoId: string;
  numeroCorrelativo: string;
  fechaVencimiento: string;
  tipoVencimiento: TipoVencimientoPreparado;
}

/** Controlled-droga movimiento whose `asiento_contralor` EGRESO needs the receta's asiento id (INV-L08, same tx). */
export interface EgresoControlado {
  movimientoId: string;
  drogaId: string;
  drogaNombre: string;
  unidadBaseId: string;
  cantidad: string;
}

/** Returned by `confirmarPreparacionEnTx` so the caller writes the receta's single asiento in the same transaction. */
export interface ConfirmacionDeItem {
  id: string;
  fechaVencimiento: string;
  tipoVencimiento: TipoVencimientoPreparado;
  contexto: RecetaContextoAsiento;
  formulaTexto: string;
  detalles: DetalleDeItem[];
  egresosControlados: EgresoControlado[];
}

export const confirmarPreparacionCommand = defineCommand({
  name: "preparaciones.confirmar",
  permiso: "preparaciones.confirmar",
  // No requireRecentReauth: session (or PIN in cuenta de sector) identifies who confirms.
  input: confirmarPreparacionInput,
  audit: { entidad: "preparacion", accion: TipoAccion.CONFIRMAR },
  handler: async ({ tx, session, input }) => {
    // Reserved preparaciones confirm only via "Imprimir etiquetas" from the receta; lock preparación before checking.
    if (!(await lockPreparacionParaAccion(tx, session.tenantId, input.preparacionId))) {
      throw new NotFoundError("Preparación no encontrada.");
    }
    if ((await listReservasDePreparacion(tx, session.tenantId, input.preparacionId)).length > 0) {
      throw new DomainError("Esta preparación tiene stock reservado: se confirma con \"Imprimir etiquetas\" desde la receta.");
    }

    // Lock receta after preparación (same order as every command) so no sibling ítem can confirm concurrently.
    const preparacion = await getPreparacionParaAccion(tx, session.tenantId, input.preparacionId);
    if (!preparacion) throw new NotFoundError("Preparación no encontrada.");
    const contextoInicial = await getRecetaContextoAsiento(tx, session.tenantId, preparacion.itemRecetaId);
    if (!contextoInicial) throw new NotFoundError("No se pudo resolver el contexto de la receta para el asiento.");
    if (!(await lockRecetaParaTransicion(tx, session.tenantId, contextoInicial.recetaId))) throw new NotFoundError("Receta no encontrada.");
    const itemIds = (await listItemIdsDeReceta(tx, session.tenantId, contextoInicial.recetaId)) ?? [];
    if (preparacion.estado === "INICIADA") {
      const vivas = await listPreparacionesVivasDeItems(tx, session.tenantId, itemIds);
      validarConfirmacionIndividual(
        itemIds.map((itemRecetaId) => {
          const delItem = vivas.filter((p) => p.itemRecetaId === itemRecetaId);
          const estadoPreparacion = delItem.some((p) => p.estado === "CONFIRMADA") ? "CONFIRMADA" : delItem.some((p) => p.estado === "INICIADA") ? "INICIADA" : null;
          return { itemRecetaId, estadoPreparacion };
        }),
        preparacion.itemRecetaId,
      );
    }

    const item = await confirmarPreparacionEnTx(tx, session, {
      preparacionId: input.preparacionId,
      seleccion: { modo: "automatica", entradas: input.lineas, pesadaAutorizadaPorId: input.pesadaAutorizadaPorId },
      tipoVencimiento: input.tipoVencimiento,
    });
    const asiento = await registrarAsientoRecetaEnTx(tx, session, {
      contexto: item.contexto,
      items: [{ ...item, numero: itemIds.indexOf(preparacion.itemRecetaId) + 1, preparacionId: item.id }],
    });
    const confirmada: ConfirmacionResultado = {
      id: item.id,
      asientoId: asiento.id,
      numeroCorrelativo: asiento.numeroCorrelativo,
      fechaVencimiento: item.fechaVencimiento,
      tipoVencimiento: item.tipoVencimiento,
    };
    return {
      output: confirmada,
      audit: {
        entidadId: confirmada.id,
        valorNuevo: {
          estado: "CONFIRMADA",
          asientoRecetarioId: confirmada.asientoId,
          asientoRecetario: `Nº ${confirmada.numeroCorrelativo}`,
          numeroCorrelativo: confirmada.numeroCorrelativo,
          fechaVencimiento: confirmada.fechaVencimiento,
          tipoVencimiento: confirmada.tipoVencimiento,
        },
      },
    };
  },
});

/**
 * Runs confirmación inside the caller's tx (shared with `confirmarDesdeReservasEnTx`).
 * Caller must write the receta's asiento in the same tx (INV-P04 / INV-L08 deferred).
 */
export async function confirmarPreparacionEnTx(
  tx: Prisma.TransactionClient,
  session: AuthenticatedSession,
  input: { preparacionId: string; seleccion: SeleccionDePartidas; tipoVencimiento: TipoVencimientoPreparado },
): Promise<ConfirmacionDeItem> {
  const locked = await lockPreparacionParaAccion(tx, session.tenantId, input.preparacionId);
  if (!locked) throw new NotFoundError("Preparación no encontrada.");

  const preparacion = await getPreparacionParaAccion(tx, session.tenantId, input.preparacionId);
  if (!preparacion) throw new NotFoundError("Preparación no encontrada.");
  if (preparacion.estado !== "INICIADA") {
    throw new DomainError(`Esta preparación ya no está INICIADA (estado actual: ${preparacion.estado}): no se puede confirmar.`);
  }

  const jornada = await jornadaActualTenant(tx, session.tenantId);
  if (await existeCierreParaJornada(tx, session.tenantId, jornada)) {
    throw new DomainError(
      "La jornada de hoy ya fue firmada por el Director Técnico: no se pueden confirmar preparaciones para el día de hoy.",
    );
  }

  const contexto = await getRecetaContextoAsiento(tx, session.tenantId, preparacion.itemRecetaId);
  if (!contexto) throw new NotFoundError("No se pudo resolver el contexto de la receta para el asiento.");
  if (!(await lockRecetaParaTransicion(tx, session.tenantId, contexto.recetaId))) throw new NotFoundError("Receta no encontrada.");
  const estadoInicial = await getRecetaEstado(tx, session.tenantId, contexto.recetaId);
  if (!estadoInicial || !ESTADOS_RECETA_EN_LABORATORIO.has(estadoInicial)) {
    throw new DomainError(`La receta está en estado ${estadoInicial ?? "desconocido"}: no se puede confirmar la preparación ni registrarla en el libro recetario.`);
  }
  const ultimaFicha = await getUltimaFichaDeItem(tx, session.tenantId, preparacion.itemRecetaId);
  if (!ultimaFicha || ultimaFicha.id !== preparacion.fichaTecnicaId) {
    throw new DomainError(
      "La ficha técnica de esta preparación ya no es la última versión del ítem: liberá la reserva (o descartá la preparación) y volvé a prepararlo con la ficha vigente.",
    );
  }

  const detalles: Array<{ lineaPesajeId: string; descripcion: string; cantidad: string; unidadTexto: string; orden: number; esInsumo: boolean }> = [];
  // Controlled-droga movimientos wait for the receta's asiento_recetario id (written after all ítems confirm).
  const movimientosControlados: EgresoControlado[] = [];

  try {
    const plan = await planificarConsumoEnTx(tx, session.tenantId, {
      preparacionId: input.preparacionId,
      fichaTecnicaId: preparacion.fichaTecnicaId,
      seleccion: input.seleccion,
      jornada,
    });

    for (const { linea, elegido, split: reparto, totalFisico, esDesvio, pesada } of plan) {
      if (pesada) {
        await insertPesadaReal(tx, {
          tenantId: session.tenantId,
          preparacionId: input.preparacionId,
          lineaPesajeId: linea.id,
          cantidadEsperada: pesada.esperada.toString(),
          cantidadReal: pesada.real.toString(),
          margen: pesada.margen.toString(),
          autorizadoPorId: pesada.autorizadoPorId,
          registradoPorId: session.usuario.id,
        });
      }

      const droga = await getDrogaTipoControl(tx, session.tenantId, linea.drogaId);
      const fechaActivacionContralor = await getFechaActivacionContralor(tx, session.tenantId);
      const contralorActivo = droga !== null && droga.tipoControl !== "NINGUNO" && fechaActivacionContralor !== null;
      const esInsumo = droga !== null && droga.clase !== "DROGA";
      const esEquivalenciaManual = Boolean(!linea.esEnraseManual && elegido.equivalenciaManual);

      for (const split of reparto) {
        const movimiento = await insertEgresoPreparacion(tx, {
          tenantId: session.tenantId,
          partidaId: split.partidaId,
          cantidad: split.cantidad.toString(),
          preparacionId: input.preparacionId,
          lineaPesajeId: linea.id,
          registradoPorId: session.usuario.id,
          desvioPropuesta: esDesvio,
          potenciaAplicada: split.potenciaAplicada?.toString() ?? null,
          actividadAplicada: split.actividadAplicada?.toString() ?? null,
          equivalenciaManual: esEquivalenciaManual,
        });

        if (contralorActivo && droga) {
          movimientosControlados.push({
            movimientoId: movimiento.id,
            drogaId: linea.drogaId,
            drogaNombre: droga.nombre,
            unidadBaseId: droga.unidadBaseId,
            cantidad: split.cantidad.toString(),
          });
        }
      }

      // Libro records the physical weighed amount (in unidadStock for ACTIVIDAD lines).
      const esActividad = linea.unidad.tipoMagnitud === "ACTIVIDAD";
      detalles.push({
        lineaPesajeId: linea.id,
        descripcion: linea.drogaNombre,
        cantidad: totalFisico.toString(),
        unidadTexto: esActividad ? linea.unidadStock.simbolo : linea.unidadSimbolo,
        orden: linea.orden,
        esInsumo,
      });
    }

    // Excipiente and insumos consume from their own reservas (no línea, no contralor, no detalle).
    await consumirExcipienteEnTx(tx, session, { preparacionId: input.preparacionId, jornada });
    await consumirInsumosEnTx(tx, session, { preparacionId: input.preparacionId, jornada });

    const soloInsumos = detalles.every((d) => d.esInsumo);
    const detallesLibro = detalles.filter((d) => soloInsumos || !d.esInsumo).map((d) => ({ lineaPesajeId: d.lineaPesajeId, descripcion: d.descripcion, cantidad: d.cantidad, unidadTexto: d.unidadTexto, orden: d.orden }));
    const itemPrescripto = await getItemPrescriptoDePreparacion(tx, session.tenantId, input.preparacionId);
    if (!itemPrescripto) throw new NotFoundError("No se encontró el ítem de la receta de esta preparación.");
    const formulaTexto = formatearFormulaPrescripcion(itemPrescripto);

    // `jornada` is tenant-local (`fsj.jornada_actual`), read in the same tx as the expiry snapshot.
    const mesesVencimiento = await getMesesVencimientoPreparado(tx, session.tenantId);
    const fechaVencimiento = calcularVencimientoPorTipo(jornada, input.tipoVencimiento, mesesVencimiento);
    await updatePreparacionConfirmada(tx, session.tenantId, input.preparacionId, session.usuario.id, fechaVencimiento, input.tipoVencimiento);

    // Re-read: an earlier ítem in the same batch may have already moved the receta to EN_PREPARACION.
    const estadoReceta = await getRecetaEstado(tx, session.tenantId, contexto.recetaId);
    if (!estadoReceta || !ESTADOS_RECETA_EN_LABORATORIO.has(estadoReceta)) {
      throw new DomainError(`La receta está en estado ${estadoReceta ?? "desconocido"}: no se puede confirmar la preparación.`);
    }
    if (estadoReceta === "PENDIENTE_PREPARACION") {
      await updateRecetaEstado(tx, session.tenantId, contexto.recetaId, "EN_PREPARACION");
    }
    if (await todosLosItemsConfirmados(tx, session.tenantId, contexto.recetaId)) {
      await updateRecetaEstado(tx, session.tenantId, contexto.recetaId, "PREPARADA");
    }

    await deleteReservasDePreparacion(tx, session.tenantId, input.preparacionId);

    return {
      id: input.preparacionId,
      fechaVencimiento,
      tipoVencimiento: input.tipoVencimiento,
      contexto,
      formulaTexto,
      detalles: detallesLibro,
      egresosControlados: movimientosControlados,
    };
  } catch (e) {
    throw comoErrorDeDominio(e);
  }
}

/**
 * `withTenantTransaction` only calls `mapDbError` AFTER the handler has thrown (too late for an inner catch).
 * Mapping explicitly turns DB invariant errors into actionable Spanish `DomainError`s before leaving the command.
 */
export function comoErrorDeDominio(e: unknown): Error {
  const mapped = mapDbError(e);
  if (mapped instanceof InvariantViolationError) {
    return new DomainError(mensajeParaInvariante(mapped.invariantCode), { cause: mapped });
  }
  return mapped;
}

export async function confirmarPreparacion(input: ConfirmarPreparacionInput): Promise<ConfirmacionResultado> {
  const { dtUsuarioId, dtPassword, ...resto } = input;
  const pesadaAutorizadaPorId = await autorizacionDePesadaReal({ dtUsuarioId, dtPassword });
  return confirmarPreparacionCommand.execute({ ...resto, pesadaAutorizadaPorId });
}
