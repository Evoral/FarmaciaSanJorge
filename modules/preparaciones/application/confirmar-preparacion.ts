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
import { dec, Decimal } from "@/shared/decimal";
import { convertirCantidad, mismaMagnitud } from "@/shared/decimal/convertir-unidad";
import { estaVencida } from "@/modules/stock/domain/reparto";
import { factorDePartida, tieneCorreccion, type PartidaConPotencia } from "../domain/potencia";
import { partidasCompatiblesConLinea, repartirLinea, repartirPesadaReal, requiereElegirPartida, type ParteDeReparto } from "../domain/reparto-linea";
import { evaluarPesada, precisionDeLinea, unidadDePesada } from "../domain/pesada-real";
import { ESTADOS_RECETA_EN_LABORATORIO } from "../domain/toma";
import {
  validarCantidadManual,
  esDesvioPropuesta,
  requiereMotivoAperturaAdicional,
} from "../domain/preparacion";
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
  getLineasParaPreparacion,
  listPartidasElegiblesDroga,
  lockPartidasParaConfirmacion,
  getPartidasFrescas,
  insertEgresoPreparacion,
  getDrogaTipoControl,
  updatePreparacionConfirmada,
  getParametrosPesadaReal,
  insertPesadaReal,
} from "../infrastructure/confirmacion-repository";
import { deleteReservasDePreparacion, listReservasDePreparacion } from "../infrastructure/reserva-repository";
import type { RecetaContextoAsiento } from "../infrastructure/asiento-repository";
import type { LineaParaPantalla, PartidaFresca } from "../infrastructure/confirmacion-repository";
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

export interface CandidatosAutomaticos {
  lineas: LineaParaPantalla[];
  partidaIdsPorDroga: ReadonlyMap<string, readonly string[]>;
}

/** "automatica": system splits eligible partidas (abiertas first, then FEFO); "reservada": re-splits only the reserved partidas. */
export type SeleccionDePartidas =
  | {
      modo: "automatica";
      entradas: readonly LineaEntrada[];
      candidatos?: CandidatosAutomaticos;
      pesadaAutorizadaPorId?: string;
      /** Stored co-firma from a reserva, still valid for the same pesada real. */
      autorizacionesPorLinea?: ReadonlyMap<string, string>;
    }
  | { modo: "reservada"; lineas: readonly LineaReservada[] };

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

export interface LineaPlanificada {
  linea: LineaParaPantalla;
  elegido: LineaReservada;
  /** Línea unit (or manual physical quantity). */
  cantidadRequerida: Decimal;
  /** `cantidadRequerida` in the droga's unidad base (`linea.unidadStock`). */
  cantidadRequeridaStock: Decimal;
  /** Physical split in the droga's unidad base; `potenciaAplicada` null = manual enrase. */
  split: readonly ParteDeReparto[];
  /** Physical total in the línea's unit. */
  totalFisico: Decimal;
  esDesvio: boolean;
  partidas: readonly PartidaFresca[];
  pesada: PesadaPlanificada | null;
}

export interface PesadaPlanificada {
  esperada: Decimal;
  real: Decimal;
  margen: Decimal;
  autorizadoPorId: string | null;
}

export async function candidatosAutomaticosEnTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  input: { preparacionId: string | null; fichaTecnicaId: string; jornada: string },
): Promise<CandidatosAutomaticos> {
  const lineas = await getLineasParaPreparacion(tx, tenantId, input.fichaTecnicaId);
  const partidaIdsPorDroga = new Map<string, string[]>();
  for (const drogaId of new Set(lineas.map((l) => l.drogaId))) {
    const elegibles = await listPartidasElegiblesDroga(tx, tenantId, drogaId, input.preparacionId);
    partidaIdsPorDroga.set(
      drogaId,
      elegibles.filter((p) => !estaVencida(p.fechaVencimiento, input.jornada)).map((p) => p.id),
    );
  }
  return { lineas, partidaIdsPorDroga };
}

export function partidaIdsDeCandidatos(candidatos: CandidatosAutomaticos): string[] {
  return [...new Set([...candidatos.partidaIdsPorDroga.values()].flat())];
}

/**
 * Locks and validates all partidas across all líneas in one id-ordered statement without writing;
 * shared by confirmación, reserva, and pérdida so a reserva is validated identically to its confirmation.
 */
export async function planificarConsumoEnTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  input: {
    preparacionId: string;
    fichaTecnicaId: string;
    seleccion: SeleccionDePartidas;
    jornada: string;
    /** Additional partidas (e.g. excipiente) locked in the same statement to preserve lock order. */
    partidasAdicionales?: readonly string[];
  },
): Promise<LineaPlanificada[]> {
  const { jornada, seleccion } = input;
  const automatica = seleccion.modo === "automatica";

  let lineasFicha: LineaParaPantalla[];
  const elegidoPorLinea = new Map<string, LineaReservada>();
  // R25: user-chosen partidas, applied below only if candidates differ in purity.
  const elegidasPorUsuario = new Map<string, readonly string[]>();
  if (seleccion.modo === "automatica") {
    const candidatos =
      seleccion.candidatos ?? (await candidatosAutomaticosEnTx(tx, tenantId, { preparacionId: input.preparacionId, fichaTecnicaId: input.fichaTecnicaId, jornada }));
    lineasFicha = candidatos.lineas;
    const entradaPorLinea = new Map(seleccion.entradas.map((e) => [e.lineaPesajeId, e]));
    if (entradaPorLinea.size !== seleccion.entradas.length) throw new DomainError("Hay líneas repetidas en los datos enviados.");
    if (seleccion.entradas.some((e) => !lineasFicha.some((l) => l.id === e.lineaPesajeId))) {
      throw new DomainError("Los datos enviados no corresponden a las líneas de la ficha técnica: recargá la página.");
    }
    for (const linea of lineasFicha) {
      const entrada = entradaPorLinea.get(linea.id);
      elegidoPorLinea.set(linea.id, {
        lineaPesajeId: linea.id,
        partidaIds: [...(candidatos.partidaIdsPorDroga.get(linea.drogaId) ?? [])],
        cantidadManual: entrada?.cantidadManual,
        equivalenciaManual: entrada?.equivalenciaManual,
        motivoAperturaAdicional: entrada?.motivoAperturaAdicional,
        cantidadReal: entrada?.cantidadReal,
        pesadaAutorizadaPorId: seleccion.pesadaAutorizadaPorId ?? seleccion.autorizacionesPorLinea?.get(linea.id),
      });
      if (entrada?.partidaIds && entrada.partidaIds.length > 0) elegidasPorUsuario.set(linea.id, entrada.partidaIds);
    }
  } else {
    lineasFicha = await getLineasParaPreparacion(tx, tenantId, input.fichaTecnicaId);
    for (const linea of seleccion.lineas) {
      if (elegidoPorLinea.has(linea.lineaPesajeId)) throw new DomainError("Hay líneas repetidas en la reserva.");
      elegidoPorLinea.set(linea.lineaPesajeId, linea);
    }
    if (lineasFicha.length !== elegidoPorLinea.size || lineasFicha.some((l) => !elegidoPorLinea.has(l.id))) {
      throw new DomainError("La reserva no incluye exactamente las líneas de la ficha técnica: recalculá la reserva.");
    }
  }

  const todosLosPartidaIds = [...new Set([...elegidoPorLinea.values()].flatMap((l) => l.partidaIds))];
  const lockedPartidaIds = new Set(await lockPartidasParaConfirmacion(tx, tenantId, [...new Set([...todosLosPartidaIds, ...(input.partidasAdicionales ?? [])])]));
  const faltante = todosLosPartidaIds.find((id) => !lockedPartidaIds.has(id));
  if (faltante) throw new NotFoundError(`Partida no encontrada: ${faltante}.`);

  const partidasFrescas = await getPartidasFrescas(tx, tenantId, todosLosPartidaIds, input.preparacionId);
  const partidaPorId = new Map(partidasFrescas.map((p) => [p.id, p]));
  const parametrosPesada = await getParametrosPesadaReal(tx, tenantId);

  const plan: LineaPlanificada[] = [];
  const sinStock: string[] = [];
  const camposSinStock: string[] = [];
  for (const linea of lineasFicha) {
    const elegido = elegidoPorLinea.get(linea.id)!;
    const esActividad = linea.unidad.tipoMagnitud === "ACTIVIDAD";
    const esEquivalenciaManual = Boolean(elegido.equivalenciaManual);
    if (esEquivalenciaManual && (!linea.seDosificaEnUi || linea.esEnraseManual)) {
      throw new DomainError(`La línea ${linea.orden + 1} (${linea.drogaNombre}) no admite cantidad manual por falta de equivalencia.`);
    }
    const esManual = linea.esEnraseManual || esEquivalenciaManual;

    let cantidadRequerida: Decimal;
    if (esManual) {
      if (!elegido.cantidadManual) {
        const motivo = linea.cantidadPrescripta
          ? "se pesa en la balanza"
          : esEquivalenciaManual
            ? "requiere cantidad manual por falta de equivalencia"
            : "es de enrase manual";
        throw new DomainError(`La línea ${linea.orden + 1} (${linea.drogaNombre}) ${motivo}: falta la cantidad real registrada.`, {
          fields: [`cantidadManual_${linea.id}`],
        });
      }
      cantidadRequerida = dec(elegido.cantidadManual);
      validarCantidadManual(cantidadRequerida, linea.orden);
    } else {
      if (!linea.cantidadAPesar) {
        throw new DomainError(`La línea ${linea.orden + 1} (${linea.drogaNombre}) no tiene cantidad a pesar definida.`);
      }
      cantidadRequerida = dec(linea.cantidadAPesar);
    }

    // Stock is in the droga's unidad base, the línea in its magnitud's base unit (except ACTIVIDAD, which splits in U.I.
    // via each U.I. partida's actividadDeclarada). equivalenciaManual is always typed in the droga's unidad base.
    if (!esActividad && !esEquivalenciaManual && !mismaMagnitud(linea.unidad, linea.unidadStock)) {
      throw new DomainError(
        `La línea ${linea.orden + 1} (${linea.drogaNombre}) está en ${linea.unidadSimbolo} y el stock de la droga se lleva en ${linea.unidadStock.simbolo}: son magnitudes distintas y no se pueden convertir.`,
      );
    }
    const aUnidadLinea = (cantidad: Decimal) =>
      esActividad || esEquivalenciaManual ? cantidad : convertirCantidad(cantidad, linea.unidadStock, linea.unidad);
    const simboloFisico = esActividad || esEquivalenciaManual ? linea.unidadStock.simbolo : linea.unidadSimbolo;
    const cantidadRequeridaStock =
      esEquivalenciaManual || esActividad ? cantidadRequerida : convertirCantidad(cantidadRequerida, linea.unidad, linea.unidadStock);

    const frescas = elegido.partidaIds.map((id) => {
      const p = partidaPorId.get(id);
      if (!p) throw new NotFoundError(`Partida no encontrada: ${id}.`);
      if (p.drogaId !== linea.drogaId) {
        throw new DomainError(`Una partida de la línea ${linea.orden + 1} (${linea.drogaNombre}) no corresponde a esa droga.`);
      }
      return p;
    });

    // INV-S10 on fecha_vencimiento_vigente: automatic plan skips expired lots; reserved lots are refused.
    const vencida = frescas.find((p) => estaVencida(p.fechaVencimiento, jornada));
    if (vencida && !automatica) {
      throw new DomainError(
        `La partida ${vencida.lote} (${linea.drogaNombre}) está vencida: no se puede descontar stock de una partida vencida. Requiere acción del Director Técnico (reanálisis o marcarla como vencida). Recalculá la reserva.`,
      );
    }
    const usables = frescas.filter((p) => !estaVencida(p.fechaVencimiento, jornada));
    if (esEquivalenciaManual && linea.cantidadAPesar && (esActividad || mismaMagnitud(linea.unidad, linea.unidadStock))) {
      const compatibles = partidasCompatiblesConLinea(usables, linea.unidad.tipoMagnitud);
      if (compatibles.length > 0) {
        const activoRequerido = esActividad
          ? dec(linea.cantidadAPesar)
          : convertirCantidad(dec(linea.cantidadAPesar), linea.unidad, linea.unidadStock);
        const checkCompatible = repartirLinea(compatibles, activoRequerido, jornada, false, linea.unidadStock);
        if (checkCompatible.ok) {
          throw new DomainError(
            `La línea ${linea.orden + 1} (${linea.drogaNombre}): Hay stock con equivalencia: la línea se calcula con el lote.`,
            { fields: [`cantidadManual_${linea.id}`] },
          );
        }
      }
    }
    const candidatas = esEquivalenciaManual ? usables : partidasCompatiblesConLinea(usables, linea.unidad.tipoMagnitud);

    // R25: if candidates differ in purity/activity, split only over the user-chosen lots.
    let aRepartir: readonly PartidaFresca[] = candidatas;
    let porEleccion = false;
    const elegidasLinea = automatica ? elegidasPorUsuario.get(linea.id) : undefined;
    if (automatica && (elegidasLinea || requiereElegirPartida(candidatas, esManual))) {
      // A chosen partida no longer available is left out, never silently replaced.
      const elegidas = elegidasLinea ?? [];
      aRepartir = candidatas.filter((p) => elegidas.includes(p.id));
      if (aRepartir.length === 0) {
        throw new DomainError(`La línea ${linea.orden + 1} (${linea.drogaNombre}) tiene partidas de distinta pureza: elegí de qué lote se pesa.`, {
          fields: [`partidas_${linea.id}`],
        });
      }
      porEleccion = true;
    }

    // Non-manual splits in active terms (purity/activity per lot); manual takes physical quantity without purity correction.
    const resultado = repartirLinea(aRepartir, cantidadRequeridaStock, jornada, esManual, linea.unidadStock);
    if (!resultado.ok) {
      const texto =
        esActividad && !esEquivalenciaManual
          ? `Stock insuficiente de ${linea.drogaNombre}${automatica ? (porEleccion ? " en los lotes elegidos" : "") : " en las partidas reservadas"}: faltan ${resultado.faltante.toFixed()} ${linea.unidadSimbolo} de principio activo.`
          : `Stock insuficiente de ${linea.drogaNombre}${automatica ? (porEleccion ? " en los lotes elegidos" : "") : " en las partidas reservadas"}: faltan ${aUnidadLinea(resultado.faltante).toFixed()} ${simboloFisico}${
              !esManual && candidatas.some((p) => tieneCorreccion(factorDePartida(p))) ? " de principio activo" : ""
            }.`;
      if (!automatica) throw new DomainError(texto);
      sinStock.push(texto);
      if (esManual) camposSinStock.push(`cantidadManual_${linea.id}`);
      if (porEleccion) camposSinStock.push(`partidas_${linea.id}`);
      continue;
    }

    // Pesada real (openspec/specs/pesada-real/spec.md): consumes actual balance weight over the same lots; outside tolerance requires DT co-signature.
    let split = resultado.partes;
    let pesada: PesadaPlanificada | null = null;
    if (!esManual && elegido.cantidadReal) {
      const real = dec(elegido.cantidadReal);
      if (!real.isFinite() || !real.greaterThan(0)) {
        throw new DomainError(`La línea ${linea.orden + 1} (${linea.drogaNombre}): la pesada real debe ser mayor que 0.`, { fields: [`cantidadReal_${linea.id}`] });
      }
      const unidadPesada = unidadDePesada(linea.unidad, linea.unidadStock);
      const esperada = aUnidadLinea(resultado.totalFisico);
      const evaluacion = evaluarPesada(real, esperada, parametrosPesada.toleranciaPorcentaje, precisionDeLinea(unidadPesada, parametrosPesada.precisionBalanza));
      if (evaluacion.fueraDeTolerancia && !elegido.pesadaAutorizadaPorId) {
        throw new DomainError(
          `La pesada real de ${linea.drogaNombre} (${real.toFixed()} ${simboloFisico}) se desvía ${evaluacion.desvioPorcentaje.toFixed()} % de la esperada (${esperada.toFixed()} ${simboloFisico}): supera la tolerancia de ±${dec(parametrosPesada.toleranciaPorcentaje).toFixed()} %. Volvé a pesar o pedí la co-firma del Director Técnico.`,
          { fields: [`cantidadReal_${linea.id}`] },
        );
      }
      const realStock = esActividad ? real : convertirCantidad(real, linea.unidad, linea.unidadStock);
      const repartoReal = repartirPesadaReal(aRepartir, realStock, jornada);
      if (!repartoReal.ok) {
        const texto = `Stock insuficiente de ${linea.drogaNombre} para la pesada real: faltan ${aUnidadLinea(repartoReal.faltante).toFixed()} ${simboloFisico}.`;
        if (!automatica) throw new DomainError(texto);
        sinStock.push(texto);
        camposSinStock.push(`cantidadReal_${linea.id}`);
        continue;
      }
      split = repartoReal.partes;
      pesada = { esperada, real, margen: evaluacion.margen, autorizadoPorId: evaluacion.fueraDeTolerancia ? elegido.pesadaAutorizadaPorId! : null };
    }
    const usadas = split.map((parte) => parte.partidaId);

    let esDesvio = false;
    let todasElegibles: readonly (PartidaConPotencia & { elaborada: boolean })[] = candidatas;
    if (porEleccion) {
      const propuestaCanonica = repartirLinea(candidatas, cantidadRequeridaStock, jornada, esManual, linea.unidadStock);
      esDesvio = !propuestaCanonica.ok || esDesvioPropuesta(propuestaCanonica.partes.map((p) => p.partidaId), usadas);
    } else if (!automatica) {
      const elegibles = await listPartidasElegiblesDroga(tx, tenantId, linea.drogaId, input.preparacionId);
      const elegiblesCompatibles = esEquivalenciaManual ? elegibles : partidasCompatiblesConLinea(elegibles, linea.unidad.tipoMagnitud);
      const propuestaCanonica = repartirLinea(elegiblesCompatibles, cantidadRequeridaStock, jornada, esManual, linea.unidadStock);
      esDesvio = !propuestaCanonica.ok || esDesvioPropuesta(propuestaCanonica.partes.map((p) => p.partidaId), usadas);
      todasElegibles = elegiblesCompatibles;
    }

    // INV-S18: check against all eligible compatible lots.
    const partidasConEstado = todasElegibles.map((p) => ({
      ...p,
      potenciaDeclarada: esManual ? null : p.potenciaDeclarada,
      actividadDeclarada: esManual ? null : p.actividadDeclarada,
      elegida: usadas.includes(p.id),
    }));
    if (requiereMotivoAperturaAdicional(partidasConEstado, cantidadRequeridaStock, jornada, linea.unidadStock) && !elegido.motivoAperturaAdicional) {
      throw new DomainError(
        `La línea ${linea.orden + 1} (${linea.drogaNombre}) abre una partida nueva mientras hay otra ya abierta con saldo suficiente: indicá el motivo${
          automatica ? "" : " (o recalculá la reserva)"
        }.`,
        { fields: [`motivoApertura_${linea.id}`] },
      );
    }

    plan.push({
      linea,
      elegido: {
        ...elegido,
        partidaIds: automatica ? usadas : elegido.partidaIds,
        cantidadReal: pesada?.real,
        pesadaAutorizadaPorId: pesada?.autorizadoPorId ?? undefined,
      },
      cantidadRequerida,
      cantidadRequeridaStock,
      split,
      totalFisico: pesada ? pesada.real : aUnidadLinea(resultado.totalFisico),
      esDesvio,
      partidas: frescas.filter((p) => usadas.includes(p.id)),
      pesada,
    });
  }
  if (sinStock.length > 0) throw new DomainError(sinStock.join(" "), camposSinStock.length > 0 ? { fields: camposSinStock } : undefined);
  return plan;
}

export async function confirmarPreparacion(input: ConfirmarPreparacionInput): Promise<ConfirmacionResultado> {
  const { dtUsuarioId, dtPassword, ...resto } = input;
  const pesadaAutorizadaPorId = await autorizacionDePesadaReal({ dtUsuarioId, dtPassword });
  return confirmarPreparacionCommand.execute({ ...resto, pesadaAutorizadaPorId });
}
