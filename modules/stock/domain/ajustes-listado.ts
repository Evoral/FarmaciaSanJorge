import { filtroFechaIso } from "@/shared/validation";
import { esMotivoAjuste, type MotivoAjuste } from "./partida";

export interface FiltrosAjustes {
  q?: string;
  motivo?: MotivoAjuste;
  desde?: string;
  hasta?: string;
}

export type ParamsAjustes = Partial<Record<"q" | "motivo" | "desde" | "hasta", string>>;

export function parseFiltrosAjustes(params: ParamsAjustes): FiltrosAjustes {
  const q = params.q?.trim() || undefined;
  const motivo = params.motivo && esMotivoAjuste(params.motivo) ? params.motivo : undefined;
  const desde = filtroFechaIso(params.desde);
  const hasta = filtroFechaIso(params.hasta);
  return { q, motivo, desde, hasta };
}

export function rangoAjustesInvalido(filtros: FiltrosAjustes): boolean {
  return Boolean(filtros.desde && filtros.hasta && filtros.desde > filtros.hasta);
}

export function hayFiltrosAjustes(filtros: FiltrosAjustes): boolean {
  return Boolean(filtros.q || filtros.motivo || filtros.desde || filtros.hasta);
}

export function ajustesSearchParams(filtros: FiltrosAjustes, page?: number): URLSearchParams {
  const qs = new URLSearchParams();
  if (filtros.q) qs.set("q", filtros.q);
  if (filtros.motivo) qs.set("motivo", filtros.motivo);
  if (filtros.desde) qs.set("desde", filtros.desde);
  if (filtros.hasta) qs.set("hasta", filtros.hasta);
  if (page !== undefined) qs.set("page", String(page));
  return qs;
}

/** Explicit allowlist to prevent open redirects via `?volverA=`. */
export const RETORNOS_AJUSTE = ["/stock/ajustes"] as const;
export type RetornoAjuste = (typeof RETORNOS_AJUSTE)[number];
export const RETORNO_AJUSTE_DEFAULT: RetornoAjuste = "/stock/ajustes";
export const PARAM_VOLVER_AJUSTE = "volverA";

export function retornoAjuste(valor: unknown): RetornoAjuste {
  return RETORNOS_AJUSTE.find((retorno) => retorno === valor) ?? RETORNO_AJUSTE_DEFAULT;
}

export function retornoAjusteRegistrado(retorno: RetornoAjuste): string {
  return `${retorno}?registrado=1`;
}

export function conRetornoAjuste(href: string, retorno: RetornoAjuste): string {
  if (retorno === RETORNO_AJUSTE_DEFAULT) return href;
  const [path, query = ""] = href.split("?", 2) as [string, string?];
  const params = new URLSearchParams(query);
  params.set(PARAM_VOLVER_AJUSTE, retorno);
  return `${path}?${params.toString()}`;
}
