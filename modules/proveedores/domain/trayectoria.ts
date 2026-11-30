/**
 * Pure derivation for the proveedor Trayectoria (openspec/specs/trayectoria-proveedor/spec.md).
 * Optional blocks arrive empty when unpermitted; `AccesoTrayectoriaProveedor` distinguishes "no data" from "not allowed".
 */
import { Decimal, dec } from "@/shared/decimal";
import { DIAS_ALERTA_VENCIMIENTO_PARTIDA_DEFAULT } from "@/modules/stock/domain/partida";
import { uuid } from "@/shared/validation";

export const PAGE_SIZE_TRAYECTORIA_PROVEEDOR = 10;

export const PAGE_MAX_TRAYECTORIA_PROVEEDOR = 100_000;

export const MOVIMIENTOS_POR_PARTIDA_MAX = 20;

export const PREPARACIONES_POR_PARTIDA_MAX = 20;

export const CORRECCIONES_POR_PARTIDA_MAX = 20;

export const DROGAS_FILTRO_MAX = 20;

/** Bounds `::int` and `Date.UTC` arithmetic against overflow from extreme alert-window values. */
export const DIAS_ALERTA_MAX = 3650;

/** Priority order (highest first); estado is derived, never stored. */
export const ESTADOS_PARTIDA = ["AGOTADA", "VENCIDA", "POR_VENCER", "ABIERTA", "VIGENTE"] as const;
export type EstadoPartida = (typeof ESTADOS_PARTIDA)[number];

export const ESTADO_PARTIDA_LABELS: Readonly<Record<EstadoPartida, string>> = {
  AGOTADA: "Agotada",
  VENCIDA: "Vencida",
  POR_VENCER: "Por vencer",
  ABIERTA: "Abierta",
  VIGENTE: "Vigente",
};

/**
 * Mirrors stock's `getDiasAlertaVencimiento` so /stock and Trayectoria agree,
 * clamping to `DIAS_ALERTA_MAX` to prevent SQL `::int` or `Date.UTC` overflow.
 */
export function parseDiasAlertaVencimiento(raw: string | null | undefined): number {
  const parsed = Number.parseInt(raw ?? DIAS_ALERTA_VENCIMIENTO_PARTIDA_DEFAULT, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return 30;
  return Math.min(parsed, DIAS_ALERTA_MAX);
}

/** UTC calendar arithmetic avoids DST drift; clamps `dias` so `toISOString` never throws RangeError. */
export function sumarDiasAJornada(jornada: string, dias: number): string {
  const [anio, mes, dia] = jornada.split("-").map(Number) as [number, number, number];
  const acotados = Number.isFinite(dias) ? Math.min(Math.max(Math.trunc(dias), 0), DIAS_ALERTA_MAX) : 0;
  return new Date(Date.UTC(anio, mes - 1, dia + acotados)).toISOString().slice(0, 10);
}

/** A Postgres `date` arrives as UTC midnight: its calendar day is the UTC one (never the server's zone). */
export function fechaCalendario(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

export interface PartidaParaEstado {
  cantidadDisponible: string;
  /** Latest reanálisis date if any, else original vencimiento (UTC midnight). */
  fechaVencimiento: Date | null;
  fechaApertura: Date | null;
}

export interface ContextoEstadoPartida {
  /** Tenant's `fsj.jornada_actual` (YYYY-MM-DD); never `new Date()`. */
  jornada: string;
  diasAlerta: number;
}

/** Matches stock alert predicates so /stock and Trayectoria never disagree; YYYY-MM-DD strings compare in calendar order. */
export function derivarEstadoPartida(partida: PartidaParaEstado, contexto: ContextoEstadoPartida): EstadoPartida {
  if (!dec(partida.cantidadDisponible).greaterThan(0)) return "AGOTADA";
  // Partidas without vencimiento (e.g. insumos) are never VENCIDA or POR_VENCER.
  const vencimiento = partida.fechaVencimiento ? fechaCalendario(partida.fechaVencimiento) : null;
  if (vencimiento !== null && vencimiento < contexto.jornada) return "VENCIDA";
  if (vencimiento !== null && vencimiento <= sumarDiasAJornada(contexto.jornada, contexto.diasAlerta)) return "POR_VENCER";
  if (partida.fechaApertura !== null) return "ABIERTA";
  return "VIGENTE";
}

export interface AccesoTrayectoriaProveedor {
  costos: boolean;
  preparaciones: boolean;
  contralor: boolean;
  correcciones: boolean;
  linkPartida: boolean;
}

export interface ProveedorTrayectoria {
  id: string;
  razonSocial: string;
  cuit: string;
  fechaBaja: Date | null;
  motivoBaja: string | null;
}

export interface ResumenCrudo {
  partidas: number;
  drogasDistintas: number;
  ultimoIngreso: Date | null;
  vencidasConSaldo: number;
  porVencer: number;
}

export interface TotalesCostoCrudos {
  totalComprado: string;
  stockValorizado: string;
}

export interface DrogaOpcion {
  id: string;
  nombre: string;
}

export interface PartidaCruda {
  id: string;
  drogaNombre: string;
  esControlada: boolean;
  unidadBaseId: string;
  unidadBaseSimbolo: string;
  lote: string;
  fechaIngreso: Date;
  fechaVencimiento: Date | null;
  fechaApertura: Date | null;
  cantidadInicial: string;
  cantidadDisponible: string;
  costoUnitario: string | null;
}

export type TipoMovimientoValor = "INGRESO_COMPRA" | "INGRESO_INICIAL" | "INGRESO_ELABORACION" | "EGRESO_PREPARACION" | "EGRESO_ELABORACION" | "AJUSTE" | "CORRECCION_INICIAL_SUMA" | "CORRECCION_INICIAL_RESTA";

export interface MovimientoCrudo {
  id: string;
  partidaId: string;
  tipo: TipoMovimientoValor;
  cantidad: string;
  motivoAjuste: string | null;
  observacion: string | null;
  registradoEn: Date;
  registradoPorId: string;
  autorizadoPorId: string | null;
  totalDePartida: number;
}

export interface UsuarioNombre {
  id: string;
  nombre: string;
  apellido: string;
}

export interface PreparacionCruda {
  partidaId: string;
  id: string;
  estado: "INICIADA" | "CONFIRMADA" | "DESCARTADA";
  iniciadaEn: Date;
  confirmadaEn: Date | null;
  descartadaEn: Date | null;
  totalDePartida: number;
}

export interface ContralorCrudo {
  partidaId: string;
  numeroValeAdquisicion: string | null;
  /** `null` if the ingreso predates the tenant's active contralor. */
  numeroAsiento: string | null;
}

export interface AuditoriaCostoCruda {
  id: string;
  partidaId: string;
  valorAnterior: unknown;
  valorNuevo: unknown;
  motivo: string | null;
  ocurridoEn: Date;
  usuarioNombre: string;
  usuarioApellido: string;
}

export interface TrayectoriaProveedorCruda {
  proveedor: ProveedorTrayectoria;
  zonaHoraria: string;
  jornada: string;
  diasAlerta: number;
  resumen: ResumenCrudo;
  totales: TotalesCostoCrudos | null;
  drogasDisponibles: DrogaOpcion[];
  drogaIds: string[];
  totalFiltrado: number;
  page: number;
  partidas: PartidaCruda[];
  movimientos: MovimientoCrudo[];
  usuarios: UsuarioNombre[];
  preparaciones: PreparacionCruda[];
  contralor: ContralorCrudo[];
  auditoria: AuditoriaCostoCruda[];
}

export interface ResumenTrayectoriaProveedor {
  partidas: number;
  drogasDistintas: number;
  ultimoIngreso: Date | null;
  vencidasConSaldo: number;
  porVencer: number;
  /** `null` without permission; reflects current partida cost (no cost history exists). */
  totales: TotalesCostoCrudos | null;
}

export interface MovimientoTrayectoria {
  id: string;
  tipo: TipoMovimientoValor;
  cantidad: string;
  motivoAjuste: string | null;
  observacion: string | null;
  registradoEn: Date;
  registradoPor: string;
  autorizadoPor: string | null;
}

export interface PreparacionTrayectoria {
  id: string;
  estado: "INICIADA" | "CONFIRMADA" | "DESCARTADA";
  iniciadaEn: Date;
  confirmadaEn: Date | null;
  descartadaEn: Date | null;
}

export interface ContralorTrayectoria {
  numeroValeAdquisicion: string | null;
  numeroAsiento: string | null;
}

export interface CorreccionesTrayectoria {
  items: CorreccionCostoTrayectoria[];
  hayMas: boolean;
}

export interface CorreccionCostoTrayectoria {
  id: string;
  costoAnterior: string | null;
  costoNuevo: string | null;
  motivo: string | null;
  quien: string;
  cuando: Date;
}

export interface ListaAcotada<T> {
  items: T[];
  total: number;
  hayMas: boolean;
}

export interface PartidaTrayectoria {
  id: string;
  drogaNombre: string;
  unidadBaseId: string;
  unidadBaseSimbolo: string;
  lote: string;
  fechaIngreso: Date;
  fechaVencimiento: Date | null;
  fechaApertura: Date | null;
  cantidadInicial: string;
  cantidadDisponible: string;
  estado: EstadoPartida;
  costoUnitario: string | null;
  movimientos: ListaAcotada<MovimientoTrayectoria>;
  preparaciones: ListaAcotada<PreparacionTrayectoria> | null;
  contralor: ContralorTrayectoria | null;
  correcciones: CorreccionesTrayectoria | null;
}

export interface PaginacionTrayectoriaProveedor {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface TrayectoriaProveedor {
  proveedor: ProveedorTrayectoria;
  acceso: AccesoTrayectoriaProveedor;
  zonaHoraria: string;
  resumen: ResumenTrayectoriaProveedor;
  drogasDisponibles: DrogaOpcion[];
  drogaIds: string[];
  partidas: PartidaTrayectoria[];
  paginacion: PaginacionTrayectoriaProveedor;
}

export function calcularPaginacion(total: number, page: number, pageSize: number = PAGE_SIZE_TRAYECTORIA_PROVEEDOR): PaginacionTrayectoriaProveedor {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return { page: Math.min(Math.max(1, page), totalPages), pageSize, total, totalPages };
}

/** Lowercases UUIDs to match Postgres string comparisons and silently drops invalid entries. */
export function parsearDrogaIds(raw: string | readonly string[] | undefined): string[] {
  const lista = raw === undefined ? [] : typeof raw === "string" ? [raw] : raw;
  const ids = new Set<string>();
  for (const valor of lista) {
    if (ids.size >= DROGAS_FILTRO_MAX) break;
    if (typeof valor === "string" && uuid.safeParse(valor).success) ids.add(valor.toLowerCase());
  }
  return [...ids];
}

/** Trust boundary: drops requested ids that do not belong to the proveedor. */
export function filtrarDrogasDelProveedor(ids: readonly string[], disponibles: readonly DrogaOpcion[]): string[] {
  const propias = new Set(disponibles.map((d) => d.id));
  return ids.filter((id) => propias.has(id));
}

/** Preserves `disponibles` name order so filter chips do not reshuffle when the URL changes. */
export function drogasSeleccionadas(disponibles: readonly DrogaOpcion[], ids: readonly string[]): DrogaOpcion[] {
  const elegidas = new Set(ids);
  return disponibles.filter((d) => elegidas.has(d.id));
}

export function drogasRestantes(disponibles: readonly DrogaOpcion[], ids: readonly string[]): DrogaOpcion[] {
  const elegidas = new Set(ids);
  return disponibles.filter((d) => !elegidas.has(d.id));
}

function costoDelDiff(valor: unknown): string | null {
  if (valor === null || typeof valor !== "object" || Array.isArray(valor)) return null;
  const costo = (valor as Record<string, unknown>)["costoUnitario"];
  if (typeof costo !== "string" && typeof costo !== "number") return null;
  try {
    return new Decimal(costo).toFixed();
  } catch {
    return null;
  }
}

function tocaCosto(valor: unknown): boolean {
  return valor !== null && typeof valor === "object" && !Array.isArray(valor) && Object.hasOwn(valor, "costoUnitario");
}

/** Returns `null` if the audit diff did not touch `costoUnitario` (other partida edits are not cost corrections). */
export function correccionDeCosto(valorAnterior: unknown, valorNuevo: unknown): { costoAnterior: string | null; costoNuevo: string | null } | null {
  if (!tocaCosto(valorAnterior) && !tocaCosto(valorNuevo)) return null;
  return { costoAnterior: costoDelDiff(valorAnterior), costoNuevo: costoDelDiff(valorNuevo) };
}

function nombreCompleto(usuario: UsuarioNombre | undefined): string {
  return usuario ? `${usuario.nombre} ${usuario.apellido}` : "—";
}

function agrupar<T extends { partidaId: string }>(filas: readonly T[]): Map<string, T[]> {
  const porPartida = new Map<string, T[]>();
  for (const fila of filas) {
    const lista = porPartida.get(fila.partidaId);
    if (lista) lista.push(fila);
    else porPartida.set(fila.partidaId, [fila]);
  }
  return porPartida;
}

function acotar<T>(items: T[], total: number): ListaAcotada<T> {
  return { items, total, hayMas: total > items.length };
}

function armarCorrecciones(filas: readonly AuditoriaCostoCruda[], costos: boolean): CorreccionesTrayectoria {
  const todas = filas.flatMap((a) => {
    const diff = correccionDeCosto(a.valorAnterior, a.valorNuevo);
    return diff
      ? [
          {
            id: a.id,
            costoAnterior: costos ? diff.costoAnterior : null,
            costoNuevo: costos ? diff.costoNuevo : null,
            motivo: a.motivo,
            quien: `${a.usuarioNombre} ${a.usuarioApellido}`,
            cuando: a.ocurridoEn,
          },
        ]
      : [];
  });
  return { items: todas.slice(0, CORRECCIONES_POR_PARTIDA_MAX), hayMas: todas.length > CORRECCIONES_POR_PARTIDA_MAX };
}

/** Defense in depth: omits optional blocks unless `acceso` allows them, even if raw rows were passed. */
export function armarTrayectoriaProveedor(cruda: TrayectoriaProveedorCruda, acceso: AccesoTrayectoriaProveedor): TrayectoriaProveedor {
  const usuarios = new Map(cruda.usuarios.map((u) => [u.id, u]));
  const movimientos = agrupar(cruda.movimientos);
  const preparaciones = agrupar(cruda.preparaciones);
  const contralor = new Map(cruda.contralor.map((c) => [c.partidaId, c]));
  const correcciones = agrupar(cruda.auditoria);
  const contexto: ContextoEstadoPartida = { jornada: cruda.jornada, diasAlerta: cruda.diasAlerta };

  const partidas: PartidaTrayectoria[] = cruda.partidas.map((p) => {
    const movs = movimientos.get(p.id) ?? [];
    const preps = preparaciones.get(p.id) ?? [];
    const asiento = contralor.get(p.id);
    return {
      id: p.id,
      drogaNombre: p.drogaNombre,
      unidadBaseId: p.unidadBaseId,
      unidadBaseSimbolo: p.unidadBaseSimbolo,
      lote: p.lote,
      fechaIngreso: p.fechaIngreso,
      fechaVencimiento: p.fechaVencimiento,
      fechaApertura: p.fechaApertura,
      cantidadInicial: p.cantidadInicial,
      cantidadDisponible: p.cantidadDisponible,
      estado: derivarEstadoPartida(p, contexto),
      costoUnitario: acceso.costos ? p.costoUnitario : null,
      movimientos: acotar(
        movs.map((m) => ({
          id: m.id,
          tipo: m.tipo,
          cantidad: m.cantidad,
          motivoAjuste: m.motivoAjuste,
          observacion: m.observacion,
          registradoEn: m.registradoEn,
          registradoPor: nombreCompleto(usuarios.get(m.registradoPorId)),
          autorizadoPor: m.autorizadoPorId ? nombreCompleto(usuarios.get(m.autorizadoPorId)) : null,
        })),
        movs[0]?.totalDePartida ?? 0,
      ),
      preparaciones: acceso.preparaciones
        ? acotar(
            preps.map((r) => ({ id: r.id, estado: r.estado, iniciadaEn: r.iniciadaEn, confirmadaEn: r.confirmadaEn, descartadaEn: r.descartadaEn })),
            preps[0]?.totalDePartida ?? 0,
          )
        : null,
      contralor:
        acceso.contralor && p.esControlada ? { numeroValeAdquisicion: asiento?.numeroValeAdquisicion ?? null, numeroAsiento: asiento?.numeroAsiento ?? null } : null,
      correcciones: acceso.correcciones ? armarCorrecciones(correcciones.get(p.id) ?? [], acceso.costos) : null,
    };
  });

  return {
    proveedor: cruda.proveedor,
    acceso,
    zonaHoraria: cruda.zonaHoraria,
    resumen: {
      partidas: cruda.resumen.partidas,
      drogasDistintas: cruda.resumen.drogasDistintas,
      ultimoIngreso: cruda.resumen.ultimoIngreso,
      vencidasConSaldo: cruda.resumen.vencidasConSaldo,
      porVencer: cruda.resumen.porVencer,
      totales: acceso.costos ? cruda.totales : null,
    },
    drogasDisponibles: cruda.drogasDisponibles,
    drogaIds: cruda.drogaIds,
    partidas,
    paginacion: calcularPaginacion(cruda.totalFiltrado, cruda.page),
  };
}
