/**
 * Pure derivation for the droga "Historial" view (openspec/specs/historial-droga/spec.md): recetas that consumed
 * this droga via EGRESO_PREPARACION. No paciente data or free text is ever logged.
 */
import { formatVencimientoLote } from "@/shared/format/fecha";
import { uuid } from "@/shared/validation";

export const PAGE_SIZE_HISTORIAL_DROGA = 20;

/** Upper bound of `?page=`; callers clamp to it before the repository clamps to the last real page. */
export const PAGE_MAX_HISTORIAL_DROGA = 100_000;

export const PARTIDAS_FILTRO_MAX = 20;

/**
 * Derived from session permisos: the repository only queries what is `true`, and the UI only renders/links what is
 * `true`, so "no data" and "not allowed" are never confused.
 */
export interface AccesoHistorialDroga {
  /** `pacientes.gestionar`: the paciente name column (otherwise "—"). */
  pacientes: boolean;
  /** `stock.ver`: link to /partidas/[id] AND the unit-catalog conversion of quantities. */
  stock: boolean;
}

export interface DrogaHistorial {
  id: string;
  nombre: string;
  fechaBaja: Date | null;
  /** Unidad base for every quantity in this view. */
  unidadBaseId: string;
  unidadBaseSimbolo: string;
}

export interface PartidaOpcion {
  id: string;
  lote: string;
  proveedor: string;
  /** Postgres `date` (UTC midnight); `null` = does not expire (insumo). */
  fechaVencimiento: Date | null;
}

export interface RecetaConsumoCruda {
  id: string;
  /** `numero_interno` is a bigint: read as text. */
  numeroInterno: string;
  /** `receta.estado` as text (an ANULADA receta still shows: the stock was consumed). */
  estado: string;
  /** Latest `preparacion.confirmada_en` among the droga's movements of this receta. */
  preparadaEn: Date | null;
  /** SQL `SUM(movimiento_stock.cantidad)`, decimal string, droga unidad base. */
  consumido: string;
  medicoApellido: string;
  medicoNombre: string;
}

export interface PacienteRecetaCrudo {
  recetaId: string;
  apellido: string;
  nombre: string;
}

export interface PartidaConsumidaCruda {
  recetaId: string;
  partidaId: string;
  lote: string;
  proveedor: string;
  fechaVencimiento: Date | null;
  cantidad: string;
}

export interface HistorialDrogaCruda {
  droga: DrogaHistorial;
  zonaHoraria: string;
  partidasDisponibles: PartidaOpcion[];
  /** Requested ids belonging to `partidasDisponibles`; empty = no filter. */
  partidaIds: string[];
  /** Recetas that consumed the droga, ignoring the filter. */
  totalRecetas: number;
  /** Recetas matching the filter; drives pagination. */
  totalFiltradas: number;
  /** Already clamped to the last real page. */
  page: number;
  recetas: RecetaConsumoCruda[];
  /** Empty unless `acceso.pacientes`. */
  pacientes: PacienteRecetaCrudo[];
  partidasConsumidas: PartidaConsumidaCruda[];
}

export interface PartidaConsumida {
  partidaId: string;
  lote: string;
  proveedor: string;
  fechaVencimiento: Date | null;
  cantidad: string;
}

export interface RecetaHistorial {
  id: string;
  numeroInterno: string;
  estado: string;
  preparadaEn: Date | null;
  medico: string;
  /** `null` without `pacientes.gestionar` (or without a row). */
  paciente: string | null;
  consumido: string;
  partidas: PartidaConsumida[];
}

export interface PaginacionHistorialDroga {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface HistorialDroga {
  droga: DrogaHistorial;
  acceso: AccesoHistorialDroga;
  zonaHoraria: string;
  partidasDisponibles: PartidaOpcion[];
  partidaIds: string[];
  totalRecetas: number;
  recetas: RecetaHistorial[];
  paginacion: PaginacionHistorialDroga;
}

/** Clamps `page` into `[1, totalPages]` (an empty result still has one page). */
export function calcularPaginacion(total: number, page: number, pageSize: number = PAGE_SIZE_HISTORIAL_DROGA): PaginacionHistorialDroga {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return { page: Math.min(Math.max(1, page), totalPages), pageSize, total, totalPages };
}

/**
 * Parses `?partida=` into deduplicated lowercase UUIDs (Postgres prints lowercase) capped at `PARTIDAS_FILTRO_MAX`;
 * invalid values are dropped silently. Ownership is checked in `filtrarPartidasDeLaDroga`.
 */
export function parsearPartidaIds(raw: string | readonly string[] | undefined): string[] {
  const lista = raw === undefined ? [] : typeof raw === "string" ? [raw] : raw;
  const ids = new Set<string>();
  for (const valor of lista) {
    if (ids.size >= PARTIDAS_FILTRO_MAX) break;
    if (typeof valor === "string" && uuid.safeParse(valor).success) ids.add(valor.toLowerCase());
  }
  return [...ids];
}

/** Trust boundary: keeps only ids belonging to the droga's own option partidas; unknown ids are ignored. */
export function filtrarPartidasDeLaDroga(ids: readonly string[], disponibles: readonly PartidaOpcion[]): string[] {
  const propias = new Set(disponibles.map((p) => p.id));
  return ids.filter((id) => propias.has(id));
}

/** Preserves `disponibles` order so chips never reshuffle when the URL's order changes. */
export function partidasSeleccionadas(disponibles: readonly PartidaOpcion[], ids: readonly string[]): PartidaOpcion[] {
  const elegidas = new Set(ids);
  return disponibles.filter((p) => elegidas.has(p.id));
}

export function partidasRestantes(disponibles: readonly PartidaOpcion[], ids: readonly string[]): PartidaOpcion[] {
  const elegidas = new Set(ids);
  return disponibles.filter((p) => !elegidas.has(p.id));
}

export function etiquetaPartidaOpcion(partida: PartidaOpcion): string {
  const vencimiento = partida.fechaVencimiento ? `vence ${formatVencimientoLote(partida.fechaVencimiento)}` : "sin vencimiento";
  return `Lote ${partida.lote} · ${partida.proveedor} · ${vencimiento}`;
}

export function hrefHistorialDroga(baseHref: string, partidaIds: readonly string[], page?: number): string {
  const qs = new URLSearchParams();
  for (const id of partidaIds) qs.append("partida", id);
  if (page !== undefined && page > 1) qs.set("page", String(page));
  const query = qs.toString();
  return query ? `${baseHref}?${query}` : baseHref;
}

function apellidoNombre(apellido: string, nombre: string): string {
  return `${apellido}, ${nombre}`;
}

/** Builds `paciente` ONLY when `acceso.pacientes` allows it (defense in depth: the repository already skips the query). */
export function armarHistorialDroga(cruda: HistorialDrogaCruda, acceso: AccesoHistorialDroga): HistorialDroga {
  const pacientes = new Map<string, string>(acceso.pacientes ? cruda.pacientes.map((p) => [p.recetaId, apellidoNombre(p.apellido, p.nombre)] as const) : []);

  const consumidas = new Map<string, PartidaConsumida[]>();
  for (const c of cruda.partidasConsumidas) {
    const item: PartidaConsumida = { partidaId: c.partidaId, lote: c.lote, proveedor: c.proveedor, fechaVencimiento: c.fechaVencimiento, cantidad: c.cantidad };
    const lista = consumidas.get(c.recetaId);
    if (lista) lista.push(item);
    else consumidas.set(c.recetaId, [item]);
  }

  const recetas: RecetaHistorial[] = cruda.recetas.map((r) => ({
    id: r.id,
    numeroInterno: r.numeroInterno,
    estado: r.estado,
    preparadaEn: r.preparadaEn,
    medico: apellidoNombre(r.medicoApellido, r.medicoNombre),
    paciente: pacientes.get(r.id) ?? null,
    consumido: r.consumido,
    partidas: consumidas.get(r.id) ?? [],
  }));

  return {
    droga: cruda.droga,
    acceso,
    zonaHoraria: cruda.zonaHoraria,
    partidasDisponibles: cruda.partidasDisponibles,
    partidaIds: cruda.partidaIds,
    totalRecetas: cruda.totalRecetas,
    recetas,
    paginacion: calcularPaginacion(cruda.totalFiltradas, cruda.page),
  };
}
