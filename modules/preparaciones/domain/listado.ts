/**
 * Pure filter/tab/etiqueta state helpers for `/preparaciones`
 * ("En curso" keeps `estado=INICIADA` in URLs for backwards compatibility).
 */
import type { EstadoPreparacion } from "@/generated/prisma/enums";
import { parseFiltroPagoReceta, type FiltroPagoReceta } from "@/modules/recetas/domain/pago";
import { filtroFechaIso } from "@/shared/validation";

export type PestanaPreparaciones = "PENDIENTE" | EstadoPreparacion;

export const PESTANA_PREPARACIONES_POR_DEFECTO: PestanaPreparaciones = "PENDIENTE";

export const PESTANAS_PREPARACIONES: ReadonlyArray<{ estado: PestanaPreparaciones; titulo: string }> = [
  { estado: "PENDIENTE", titulo: "Pendientes" },
  { estado: "INICIADA", titulo: "En curso" },
  { estado: "CONFIRMADA", titulo: "Confirmadas" },
  { estado: "DESCARTADA", titulo: "Descartadas" },
];

export interface FiltrosPreparaciones {
  estado: PestanaPreparaciones;
  numero?: string;
  /** `YYYY-MM-DD`: receta ingreso on Pendientes, toma on En curso, start date on other tabs. */
  desde?: string;
  hasta?: string;
  paciente?: string;
  medico?: string;
  pago?: FiltroPagoReceta;
  ingresoDesde?: string;
  ingresoHasta?: string;
  prescripcionDesde?: string;
  prescripcionHasta?: string;
  sinEtiquetaImpresa: boolean;
  page: number;
}

type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

function uno(valor: string | string[] | undefined): string | undefined {
  const v = Array.isArray(valor) ? valor[0] : valor;
  return v && v.trim().length > 0 ? v.trim() : undefined;
}

/** Rejects invalid calendar dates (spec fechas-entrada FE2). */
function fecha(valor: string | string[] | undefined): string | undefined {
  return filtroFechaIso(uno(valor));
}

function texto(valor: string | string[] | undefined): string | undefined {
  return uno(valor)?.slice(0, 100);
}

export function parsearFiltrosPreparaciones(params: SearchParams): FiltrosPreparaciones {
  const estadoCrudo = uno(params.estado);
  const estado = PESTANAS_PREPARACIONES.find((p) => p.estado === estadoCrudo)?.estado ?? PESTANA_PREPARACIONES_POR_DEFECTO;
  const numero = uno(params.numero)?.replace(/\D/g, "");
  const page = Number.parseInt(uno(params.page) ?? "1", 10);
  const conIngreso = estado !== "PENDIENTE";
  return {
    estado,
    numero: numero ? numero : undefined,
    desde: fecha(params.desde),
    hasta: fecha(params.hasta),
    paciente: texto(params.paciente),
    medico: texto(params.medico),
    pago: parseFiltroPagoReceta(uno(params.pago)),
    ingresoDesde: conIngreso ? fecha(params.ingresoDesde) : undefined,
    ingresoHasta: conIngreso ? fecha(params.ingresoHasta) : undefined,
    prescripcionDesde: fecha(params.prescripcionDesde),
    prescripcionHasta: fecha(params.prescripcionHasta),
    sinEtiquetaImpresa: estado === "CONFIRMADA" && uno(params.sinEtiqueta) === "1",
    page: Number.isFinite(page) && page >= 1 ? page : 1,
  };
}

export function hrefPreparaciones(filtros: FiltrosPreparaciones, cambios: Partial<FiltrosPreparaciones> = {}): string {
  const cambiaPestana = cambios.estado !== undefined && cambios.estado !== filtros.estado;
  const f: FiltrosPreparaciones = {
    ...filtros,
    ...(cambiaPestana ? { page: 1, sinEtiquetaImpresa: false } : {}),
    ...cambios,
  };
  const qs = new URLSearchParams();
  if (f.estado !== PESTANA_PREPARACIONES_POR_DEFECTO) qs.set("estado", f.estado);
  if (f.numero) qs.set("numero", f.numero);
  if (f.desde) qs.set("desde", f.desde);
  if (f.hasta) qs.set("hasta", f.hasta);
  if (f.paciente) qs.set("paciente", f.paciente);
  if (f.medico) qs.set("medico", f.medico);
  if (f.pago) qs.set("pago", f.pago);
  if (f.estado !== "PENDIENTE") {
    if (f.ingresoDesde) qs.set("ingresoDesde", f.ingresoDesde);
    if (f.ingresoHasta) qs.set("ingresoHasta", f.ingresoHasta);
  }
  if (f.prescripcionDesde) qs.set("prescripcionDesde", f.prescripcionDesde);
  if (f.prescripcionHasta) qs.set("prescripcionHasta", f.prescripcionHasta);
  if (f.sinEtiquetaImpresa && f.estado === "CONFIRMADA") qs.set("sinEtiqueta", "1");
  if (f.page > 1) qs.set("page", String(f.page));
  const query = qs.toString();
  return query ? `/preparaciones?${query}` : "/preparaciones";
}

export type EstadoEtiqueta = "PENDIENTE" | "GENERADA" | "IMPRESA";

export const ESTADO_ETIQUETA_LABELS: Readonly<Record<EstadoEtiqueta, string>> = {
  PENDIENTE: "Pendiente",
  GENERADA: "Generada",
  IMPRESA: "Impresa",
};

export function estadoEtiqueta(etiqueta: { impresa: boolean } | null): EstadoEtiqueta {
  if (!etiqueta) return "PENDIENTE";
  return etiqueta.impresa ? "IMPRESA" : "GENERADA";
}
