/**
 * Paciente Trayectoria derivation (openspec/specs/trayectoria-paciente/spec.md).
 * Health-adjacent data (Ley 25.326): never log or expose in URLs.
 * `AccesoTrayectoria` distinguishes "not allowed" from "no data" so empty arrays are never misread.
 */
import { Decimal, dec } from "@/shared/decimal";
import { esRecetaEnCurso } from "@/modules/recetas/domain/receta";
import type { EstadoReceta, FormaFarmaceutica, OrigenReceta } from "@/modules/recetas/domain/receta";
import { etiquetaEstadoVisual, resolverEstadoVisualAsiento } from "@/modules/libro/domain/estado-visual";
import type { EstadoLoteArchivoValue } from "@/modules/archivo/domain/lote-archivo";
import type { ModalidadEntrega } from "@/modules/entregas/domain/entrega";

export const PAGE_SIZE_TRAYECTORIA = 10;

/** Upper bound accepted by the use case; the repository clamps to the last real page. */
export const PAGE_MAX_TRAYECTORIA = 100_000;

export const PASOS_JORNADA = ["INGRESO", "PREPARACION", "LIBRO", "ENTREGA", "ARCHIVO"] as const;
export type PasoJornadaId = (typeof PASOS_JORNADA)[number];

export const PASO_JORNADA_LABELS: Readonly<Record<PasoJornadaId, string>> = {
  INGRESO: "Ingreso",
  PREPARACION: "Preparación",
  LIBRO: "Libro",
  ENTREGA: "Entrega",
  ARCHIVO: "Archivo",
};

/** `NO_APLICA` means the step will never happen (e.g. ANULADA receta). */
export type EstadoPaso = "COMPLETO" | "EN_CURSO" | "PENDIENTE" | "SIN_EFECTO" | "NO_APLICA";

export const ESTADO_PASO_LABELS: Readonly<Record<EstadoPaso, string>> = {
  COMPLETO: "Completo",
  EN_CURSO: "En curso",
  PENDIENTE: "Pendiente",
  SIN_EFECTO: "Sin efecto",
  NO_APLICA: "No aplica",
};

export const MODALIDAD_ENTREGA_LABELS: Readonly<Record<ModalidadEntrega, string>> = {
  RETIRO_PRESENCIAL: "Retiro presencial",
  ENVIO: "Envío",
};

export type EstadoPreparacionTrayectoria = "INICIADA" | "CONFIRMADA" | "DESCARTADA";
export type EstadoVisualAsientoTrayectoria = "VIGENTE" | "ANULADO" | "SIN_EFECTO";

/** Derived from session permisos via `can()`; gates both repository queries and UI blocks/links. */
export interface AccesoTrayectoria {
  presupuesto: boolean;
  preparacion: boolean;
  libro: boolean;
  archivo: boolean;
  linkReceta: boolean;
  linkEntrega: boolean;
}

export interface PacienteTrayectoria {
  id: string;
  nombre: string;
  apellido: string;
  dni: string | null;
  nroCredencial: string | null;
  fechaBaja: Date | null;
  motivoBaja: string | null;
}

export interface GrupoRecetasCrudo {
  estado: EstadoReceta;
  cantidad: number;
  ultimaIngreso: Date | null;
}

export interface RecetaCruda {
  id: string;
  numeroInterno: string;
  fechaIngreso: Date;
  fechaPrescripcion: Date;
  medicoNombre: string;
  medicoApellido: string;
  origen: OrigenReceta;
  estado: EstadoReceta;
  motivoAnulacion: string | null;
  loteArchivoId: string | null;
}

export interface ItemCrudo {
  id: string;
  recetaId: string;
  descripcion: string | null;
  formaFarmaceutica: FormaFarmaceutica;
  cantidadUnidades: number;
  drogas: string[];
}

export interface CotizacionCruda {
  itemRecetaId: string;
  precioFinal: string;
  esParcial: boolean;
  esIncompleta: boolean;
  calculadaEn: Date;
}

export interface PreparacionCruda {
  id: string;
  itemRecetaId: string;
  estado: EstadoPreparacionTrayectoria;
  iniciadaEn: Date;
  confirmadaEn: Date | null;
  descartadaEn: Date | null;
  motivoDescarte: string | null;
}

export interface AsientoCrudo {
  id: string;
  itemRecetaId: string;
  numeroCorrelativo: string;
  fechaAsiento: Date;
  estado: "VIGENTE" | "ANULADO";
  anulacion: { motivo: string; anuladoEn: Date } | null;
  rectificativoNumeroCorrelativo: string | null;
}

export interface EntregaCruda {
  recetaId: string;
  modalidad: ModalidadEntrega;
  entregadaEn: Date;
  firmaRecibida: boolean;
  firmaRecibidaEn: Date | null;
}

export interface LoteCrudo {
  id: string;
  numero: string;
  estado: EstadoLoteArchivoValue;
}

export interface TrayectoriaCruda {
  paciente: PacienteTrayectoria;
  grupos: GrupoRecetasCrudo[];
  recetas: RecetaCruda[];
  page: number;
  zonaHoraria: string;
  items: ItemCrudo[];
  cotizaciones: CotizacionCruda[];
  preparaciones: PreparacionCruda[];
  asientos: AsientoCrudo[];
  entregas: EntregaCruda[];
  lotes: LoteCrudo[];
}

export interface ResumenTrayectoria {
  total: number;
  enCurso: number;
  entregadas: number;
  anuladas: number;
  ultimaAtencion: Date | null;
}

export interface PaginacionTrayectoria {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface PresupuestoTrayectoria {
  total: string;
  itemsCotizados: number;
  itemsSinCotizar: number;
  /** Some cotizado item is partial (an excipiente is completed at preparation time). */
  esParcial: boolean;
  /** Some cotizado item was priced with less stock than needed. */
  esIncompleta: boolean;
}

export interface ItemCotizacionTrayectoria {
  precioFinal: string;
  esParcial: boolean;
  esIncompleta: boolean;
}

export interface PreparacionItemTrayectoria {
  id: string;
  estado: EstadoPreparacionTrayectoria;
  iniciadaEn: Date;
  confirmadaEn: Date | null;
  descartadaEn: Date | null;
  motivoDescarte: string | null;
}

export interface AsientoItemTrayectoria {
  id: string;
  numeroCorrelativo: string;
  fechaAsiento: Date;
  estadoVisual: EstadoVisualAsientoTrayectoria;
  etiquetaEstado: string;
}

export interface ItemTrayectoria {
  id: string;
  descripcion: string | null;
  formaFarmaceutica: FormaFarmaceutica;
  cantidadUnidades: number;
  drogas: string[];
  cotizacion: ItemCotizacionTrayectoria | null;
  preparaciones: PreparacionItemTrayectoria[];
  asiento: AsientoItemTrayectoria | null;
}

export interface EntregaTrayectoria {
  modalidad: ModalidadEntrega;
  entregadaEn: Date;
  firmaRecibida: boolean;
  firmaRecibidaEn: Date | null;
}

export interface LoteTrayectoria {
  id: string;
  numero: string;
  estado: EstadoLoteArchivoValue;
}

export interface PasoTrayectoria {
  paso: PasoJornadaId;
  estado: EstadoPaso;
}

export interface RecetaTrayectoria {
  id: string;
  numeroInterno: string;
  fechaIngreso: Date;
  fechaPrescripcion: Date;
  medico: string;
  origen: OrigenReceta;
  estado: EstadoReceta;
  motivoAnulacion: string | null;
  items: ItemTrayectoria[];
  presupuesto: PresupuestoTrayectoria | null;
  entrega: EntregaTrayectoria | null;
  lote: LoteTrayectoria | null;
  /** Only steps visible to the session, in journey order. */
  pasos: PasoTrayectoria[];
}

export interface TrayectoriaPaciente {
  paciente: PacienteTrayectoria;
  acceso: AccesoTrayectoria;
  resumen: ResumenTrayectoria;
  recetas: RecetaTrayectoria[];
  paginacion: PaginacionTrayectoria;
  /** Tenant time zone for displaying timestamptz values as the farmacia's calendar day. */
  zonaHoraria: string;
}

export function calcularResumen(grupos: readonly GrupoRecetasCrudo[]): ResumenTrayectoria {
  let total = 0;
  let enCurso = 0;
  let entregadas = 0;
  let anuladas = 0;
  let ultimaAtencion: Date | null = null;

  for (const g of grupos) {
    total += g.cantidad;
    if (g.estado === "ENTREGADA") entregadas += g.cantidad;
    if (g.estado === "ANULADA") anuladas += g.cantidad;
    // RETIRO_VENCIDO is not terminal but nobody is working on it: it is not "en curso" (openspec/specs/retiro-vencido/spec.md).
    if (esRecetaEnCurso(g.estado)) enCurso += g.cantidad;
    if (g.ultimaIngreso && (ultimaAtencion === null || g.ultimaIngreso > ultimaAtencion)) ultimaAtencion = g.ultimaIngreso;
  }

  return {
    total,
    enCurso,
    entregadas,
    anuladas,
    ultimaAtencion,
  };
}

export function calcularPaginacion(total: number, page: number, pageSize: number = PAGE_SIZE_TRAYECTORIA): PaginacionTrayectoria {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return { page: Math.min(Math.max(1, page), totalPages), pageSize, total, totalPages };
}

/** INV-R06: the vigente cotización of an item is the one with the highest `calculadaEn`. */
export function cotizacionVigentePorItem(cotizaciones: readonly CotizacionCruda[]): Map<string, CotizacionCruda> {
  const vigente = new Map<string, CotizacionCruda>();
  for (const c of cotizaciones) {
    const actual = vigente.get(c.itemRecetaId);
    if (!actual || c.calculadaEn > actual.calculadaEn) vigente.set(c.itemRecetaId, c);
  }
  return vigente;
}

export function calcularPresupuesto(itemIds: readonly string[], cotizaciones: readonly CotizacionCruda[]): PresupuestoTrayectoria | null {
  const vigentes = cotizacionVigentePorItem(cotizaciones);
  let total = new Decimal(0);
  let cotizados = 0;
  let esParcial = false;
  let esIncompleta = false;
  for (const itemId of itemIds) {
    const c = vigentes.get(itemId);
    if (!c) continue;
    cotizados += 1;
    total = total.plus(dec(c.precioFinal));
    esParcial ||= c.esParcial;
    esIncompleta ||= c.esIncompleta;
  }
  if (cotizados === 0) return null;
  return { total: total.toString(), itemsCotizados: cotizados, itemsSinCotizar: itemIds.length - cotizados, esParcial, esIncompleta };
}

/** An ANULADA receta never advances: unreached steps become NO_APLICA. */
function aplicarAnulada(estadoReceta: EstadoReceta, estado: EstadoPaso): EstadoPaso {
  if (estadoReceta === "ANULADA" && (estado === "PENDIENTE" || estado === "EN_CURSO")) return "NO_APLICA";
  return estado;
}

export function estadoPasoPreparacion(estadoReceta: EstadoReceta, items: readonly Pick<ItemTrayectoria, "preparaciones">[]): EstadoPaso {
  const confirmados = items.filter((i) => i.preparaciones.some((p) => p.estado === "CONFIRMADA")).length;
  const iniciados = items.filter((i) => i.preparaciones.some((p) => p.estado === "INICIADA")).length;
  let estado: EstadoPaso = "PENDIENTE";
  if (items.length > 0 && confirmados === items.length) estado = "COMPLETO";
  else if (confirmados + iniciados > 0) estado = "EN_CURSO";
  return aplicarAnulada(estadoReceta, estado);
}

export function estadoPasoLibro(estadoReceta: EstadoReceta, items: readonly Pick<ItemTrayectoria, "asiento">[]): EstadoPaso {
  const conAsiento = items.filter((i) => i.asiento !== null);
  const vigentes = conAsiento.filter((i) => i.asiento!.estadoVisual === "VIGENTE").length;
  let estado: EstadoPaso = "PENDIENTE";
  if (conAsiento.length > 0) {
    if (items.length > 0 && vigentes === items.length) estado = "COMPLETO";
    // SIN_EFECTO only once EVERY item has its asiento and none is in effect; an item still without asiento keeps the step open.
    else if (vigentes === 0 && conAsiento.length === items.length) estado = "SIN_EFECTO";
    else estado = "EN_CURSO";
  }
  return aplicarAnulada(estadoReceta, estado);
}

/** RETIRO_VENCIDO stays PENDIENTE (not NO_APLICA or SIN_EFECTO) because it can still be reactivated and delivered. */
export function estadoPasoEntrega(estadoReceta: EstadoReceta, entrega: Pick<EntregaTrayectoria, "modalidad" | "firmaRecibida"> | null): EstadoPaso {
  if (entrega) return entrega.modalidad === "ENVIO" && !entrega.firmaRecibida ? "EN_CURSO" : "COMPLETO";
  return aplicarAnulada(estadoReceta, "PENDIENTE");
}

export function estadoPasoArchivo(lote: LoteTrayectoria | null): EstadoPaso {
  return lote ? "COMPLETO" : "PENDIENTE";
}

function agrupar<T, K>(filas: readonly T[], clave: (fila: T) => K): Map<K, T[]> {
  const mapa = new Map<K, T[]>();
  for (const fila of filas) {
    const k = clave(fila);
    const lista = mapa.get(k);
    if (lista) lista.push(fila);
    else mapa.set(k, [fila]);
  }
  return mapa;
}

function asientoItem(asiento: AsientoCrudo): AsientoItemTrayectoria {
  // Reuses the libro's own resolution rule so this view never disagrees with /libro. The
  // anulación's user names are deliberately not loaded (not shown here: data minimization).
  const visual = resolverEstadoVisualAsiento({
    estado: asiento.estado,
    anulacion: asiento.anulacion ? { motivo: asiento.anulacion.motivo, anuladoEn: asiento.anulacion.anuladoEn, anuladoPorNombre: "", autorizadoPorNombre: "" } : null,
    rectificativoNumeroCorrelativo: asiento.rectificativoNumeroCorrelativo,
  });
  return {
    id: asiento.id,
    numeroCorrelativo: asiento.numeroCorrelativo,
    fechaAsiento: asiento.fechaAsiento,
    estadoVisual: visual.kind,
    etiquetaEstado: etiquetaEstadoVisual(visual),
  };
}

export function armarRecetasTrayectoria(cruda: TrayectoriaCruda, acceso: AccesoTrayectoria): RecetaTrayectoria[] {
  const itemsPorReceta = agrupar(cruda.items, (i) => i.recetaId);
  const cotizacionesPorItem = cotizacionVigentePorItem(cruda.cotizaciones);
  const preparacionesPorItem = agrupar(cruda.preparaciones, (p) => p.itemRecetaId);
  const asientoPorItem = new Map<string, AsientoCrudo>();
  for (const a of cruda.asientos) if (!asientoPorItem.has(a.itemRecetaId)) asientoPorItem.set(a.itemRecetaId, a);
  const entregaPorReceta = new Map(cruda.entregas.map((e) => [e.recetaId, e]));
  const lotePorId = new Map(cruda.lotes.map((l) => [l.id, l]));

  return cruda.recetas.map((receta) => {
    const items: ItemTrayectoria[] = (itemsPorReceta.get(receta.id) ?? []).map((item) => {
      const cotizacion = cotizacionesPorItem.get(item.id);
      const asiento = asientoPorItem.get(item.id);
      return {
        id: item.id,
        descripcion: item.descripcion,
        formaFarmaceutica: item.formaFarmaceutica,
        cantidadUnidades: item.cantidadUnidades,
        drogas: item.drogas,
        cotizacion: cotizacion ? { precioFinal: cotizacion.precioFinal, esParcial: cotizacion.esParcial, esIncompleta: cotizacion.esIncompleta } : null,
        preparaciones: [...(preparacionesPorItem.get(item.id) ?? [])]
          .sort((a, b) => a.iniciadaEn.getTime() - b.iniciadaEn.getTime())
          .map((p) => ({
            id: p.id,
            estado: p.estado,
            iniciadaEn: p.iniciadaEn,
            confirmadaEn: p.confirmadaEn,
            descartadaEn: p.descartadaEn,
            motivoDescarte: p.motivoDescarte,
          })),
        asiento: asiento ? asientoItem(asiento) : null,
      };
    });

    const entregaCruda = entregaPorReceta.get(receta.id);
    const entrega: EntregaTrayectoria | null = entregaCruda
      ? { modalidad: entregaCruda.modalidad, entregadaEn: entregaCruda.entregadaEn, firmaRecibida: entregaCruda.firmaRecibida, firmaRecibidaEn: entregaCruda.firmaRecibidaEn }
      : null;
    const loteCrudo = receta.loteArchivoId ? lotePorId.get(receta.loteArchivoId) : undefined;
    const lote: LoteTrayectoria | null = loteCrudo ? { id: loteCrudo.id, numero: loteCrudo.numero, estado: loteCrudo.estado } : null;

    const pasos: PasoTrayectoria[] = [{ paso: "INGRESO", estado: "COMPLETO" }];
    if (acceso.preparacion) pasos.push({ paso: "PREPARACION", estado: estadoPasoPreparacion(receta.estado, items) });
    if (acceso.libro) pasos.push({ paso: "LIBRO", estado: estadoPasoLibro(receta.estado, items) });
    pasos.push({ paso: "ENTREGA", estado: estadoPasoEntrega(receta.estado, entrega) });
    if (acceso.archivo) pasos.push({ paso: "ARCHIVO", estado: estadoPasoArchivo(lote) });

    return {
      id: receta.id,
      numeroInterno: receta.numeroInterno,
      fechaIngreso: receta.fechaIngreso,
      fechaPrescripcion: receta.fechaPrescripcion,
      medico: `${receta.medicoApellido}, ${receta.medicoNombre}`,
      origen: receta.origen,
      estado: receta.estado,
      motivoAnulacion: receta.motivoAnulacion,
      items,
      presupuesto: acceso.presupuesto ? calcularPresupuesto(items.map((i) => i.id), cruda.cotizaciones) : null,
      entrega,
      lote,
      pasos,
    };
  });
}

export function armarTrayectoria(cruda: TrayectoriaCruda, acceso: AccesoTrayectoria): TrayectoriaPaciente {
  const resumen = calcularResumen(cruda.grupos);
  return {
    paciente: cruda.paciente,
    acceso,
    resumen,
    recetas: armarRecetasTrayectoria(cruda, acceso),
    paginacion: calcularPaginacion(resumen.total, cruda.page),
    zonaHoraria: cruda.zonaHoraria,
  };
}

/** First visible step that is neither COMPLETO nor NO_APLICA (SIN_EFECTO counts because it needs attention). */
export function etapaActual(pasos: readonly PasoTrayectoria[]): PasoTrayectoria | null {
  return pasos.find((p) => p.estado !== "COMPLETO" && p.estado !== "NO_APLICA") ?? null;
}

export function resumenItems(items: readonly ItemTrayectoria[]): { primero: ItemTrayectoria; restantes: number } | null {
  const [primero] = items;
  return primero ? { primero, restantes: items.length - 1 } : null;
}
