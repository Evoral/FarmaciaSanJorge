/**
 * `/partidas/kardex`: an incomplete/hand-edited `drogaId` in the URL shows a prompt instead of querying
 * (the use case only accepts a full UUID).
 */
import Link from "next/link";
import { ArrowLeftRight, CircleAlert, Download, SearchX, X } from "lucide-react";
import { kardexMovimientos } from "@/modules/stock/application/kardex-movimientos";
import { KardexDrogaFiltro } from "@/modules/stock/ui/kardex-droga-filtro";
import { formatCantidadYSaldo } from "@/modules/stock/ui/cantidad-movimiento";
import { debeMostrarTabExistenciaInicial } from "@/modules/stock/application/cerrar-relevamiento-inicial";
import { PartidasTabs } from "../partidas-tabs";
import { MOTIVO_AJUSTE_LABELS } from "@/modules/stock/domain/partida";
import { getCatalogoUnidades } from "@/modules/unidades/application/catalogo-unidades";
import { formatFechaHora, formatFechaIso } from "@/shared/format/fecha";
import { Cantidad } from "@/shared/ui/cantidad";
import { DateInput } from "@/shared/ui/date-input";
import { FilterForm } from "@/shared/ui/filter-form";
import { TIPO_MOVIMIENTO_LABELS, etiquetaDe } from "@/shared/labels/enum-labels";
import { PageHeader } from "@/shared/ui/page-header";
import { EmptyState } from "@/shared/ui/empty-state";
import { Pagination } from "@/shared/ui/pagination";
import { ToneBadge } from "@/shared/ui/status-badge";
import type { BadgeTone } from "@/shared/ui/status-badge";
import { filtroFechaIso } from "@/shared/validation";

const PAGE_SIZE = 30;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type FilterParam = "drogaId" | "tipo" | "desde" | "hasta";

const TONO_TIPO: Record<string, BadgeTone> = {
  INGRESO_COMPRA: "success",
  INGRESO_INICIAL: "success",
  INGRESO_ELABORACION: "success",
  CORRECCION_INICIAL_SUMA: "success",
  CORRECCION_INICIAL_RESTA: "warn",
  EGRESO_PREPARACION: "neutral",
  AJUSTE: "warn",
};

interface ReporteKardexPageProps {
  searchParams: Promise<{ drogaId?: string; tipo?: string; desde?: string; hasta?: string; page?: string }>;
}

const numberFormat = new Intl.NumberFormat("es-AR");

export default async function ReporteKardexPage({ searchParams }: ReporteKardexPageProps) {
  const params = await searchParams;
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
  const tipo = params.tipo && Object.hasOwn(TIPO_MOVIMIENTO_LABELS, params.tipo) ? (params.tipo as keyof typeof TIPO_MOVIMIENTO_LABELS) : undefined;
  const drogaIdTexto = params.drogaId?.trim() ?? "";
  const drogaIdIncompleto = drogaIdTexto !== "" && !UUID_PATTERN.test(drogaIdTexto);
  const desde = filtroFechaIso(params.desde);
  const hasta = filtroFechaIso(params.hasta);

  const [result, { catalogo }, mostrarExistenciaInicial] = await Promise.all([
    drogaIdIncompleto
      ? Promise.resolve({ items: [], total: 0, page, pageSize: PAGE_SIZE, zonaHoraria: "UTC" })
      : kardexMovimientos({ drogaId: drogaIdTexto || undefined, tipo, desde, hasta, page, pageSize: PAGE_SIZE }),
    getCatalogoUnidades(),
    debeMostrarTabExistenciaInicial(),
  ]);

  /** The kardex URL with some params replaced ("" removes one); `page` always resets. */
  function filtersHref(cambios: Partial<Record<FilterParam, string>> = {}): string {
    const actuales: Record<FilterParam, string> = { drogaId: params.drogaId ?? "", tipo: params.tipo ?? "", desde: desde ?? "", hasta: hasta ?? "" };
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries({ ...actuales, ...cambios })) if (value) qs.set(key, value);
    const query = qs.toString();
    return query ? `/partidas/kardex?${query}` : "/partidas/kardex";
  }

  function pageHref(targetPage: number): string {
    const qs = new URLSearchParams();
    if (params.drogaId) qs.set("drogaId", params.drogaId);
    if (params.tipo) qs.set("tipo", params.tipo);
    if (desde) qs.set("desde", desde);
    if (hasta) qs.set("hasta", hasta);
    qs.set("page", String(targetPage));
    return `/partidas/kardex?${qs.toString()}`;
  }

  function exportHref(): string {
    const qs = new URLSearchParams();
    if (params.drogaId) qs.set("drogaId", params.drogaId);
    if (params.tipo) qs.set("tipo", params.tipo);
    if (desde) qs.set("desde", desde);
    if (hasta) qs.set("hasta", hasta);
    return `/api/stock/kardex/export/xlsx?${qs.toString()}`;
  }

  // The filtered droga's name comes from its own movements (every row is that droga); without rows it is unknown.
  const drogaFiltrada = drogaIdTexto && !drogaIdIncompleto ? { id: drogaIdTexto, nombre: result.items[0]?.drogaNombre ?? "Droga seleccionada" } : null;

  const chips: { key: FilterParam; label: string; value: string }[] = [];
  if (tipo) chips.push({ key: "tipo", label: "Tipo", value: etiquetaDe(TIPO_MOVIMIENTO_LABELS, tipo) });
  if (desde) chips.push({ key: "desde", label: "Desde", value: formatFechaIso(desde) });
  if (hasta) chips.push({ key: "hasta", label: "Hasta", value: formatFechaIso(hasta) });
  const hayFiltros = Boolean(drogaIdTexto) || chips.length > 0;

  return (
    <div className="page list-view">
      <PageHeader
        breadcrumbs={[{ label: "Inicio", href: "/" }, { label: "Stock", href: "/stock" }, { label: "Kardex de movimientos" }]}
        title="Kardex de movimientos"
        description="Ingresos, consumos y ajustes de stock, partida por partida."
        actions={
          <a href={exportHref()} className="btn btn-secondary">
            <Download className="size-4" aria-hidden />
            Exportar Excel
          </a>
        }
      />

      <PartidasTabs mostrarExistenciaInicial={mostrarExistenciaInicial} />

      <section aria-label="Filtros" className="mb-4">
        <div className="filter-bar">
          <div className="w-full min-w-0 md:w-80 md:flex-none">
            <KardexDrogaFiltro href={filtersHref()} seleccion={drogaFiltrada} />
          </div>
          <FilterForm className="flex w-full min-w-0 flex-wrap items-end gap-3 md:w-auto md:flex-1" aria-label="Filtros de kardex" hasActiveFilters={false}>
            {/* The droga is chosen in the autocomplete; this keeps it while the other filters change. */}
            <input type="hidden" name="drogaId" value={params.drogaId ?? ""} />
            <div className="field">
              <label htmlFor="tipo" className="sr-only">
                Tipo
              </label>
              <select id="tipo" name="tipo" defaultValue={params.tipo ?? ""} className="input">
                <option value="">Todos los tipos</option>
                {Object.entries(TIPO_MOVIMIENTO_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="range-field" role="group" aria-label="Rango de fechas">
              <label htmlFor="desde" className="sr-only">
                Desde
              </label>
              <DateInput id="desde" name="desde" defaultValue={desde ?? ""} />
              <span className="range-field-sep" aria-hidden>
                a
              </span>
              <label htmlFor="hasta" className="sr-only">
                Hasta
              </label>
              <DateInput id="hasta" name="hasta" defaultValue={hasta ?? ""} />
            </div>
          </FilterForm>
        </div>

        {chips.length > 0 || drogaFiltrada ? (
          <div className="filter-chips" role="group" aria-label="Filtros activos">
            {chips.map((chip) => (
              <span key={chip.key} className="chip">
                {chip.label}: <strong>{chip.value}</strong>
                <Link href={filtersHref({ [chip.key]: "" })} scroll={false} className="chip-remove" aria-label={`Quitar filtro ${chip.label}`}>
                  <X className="size-3" aria-hidden />
                </Link>
              </span>
            ))}
            {chips.length + (drogaFiltrada ? 1 : 0) > 1 ? (
              <Link href="/partidas/kardex" scroll={false} className="btn btn-ghost btn-sm">
                Limpiar filtros
              </Link>
            ) : null}
          </div>
        ) : null}
      </section>

      {drogaIdIncompleto ? (
        <p role="status" className="alert alert-warn mb-4">
          <CircleAlert aria-hidden />
          <span>
            El ID de droga del enlace está incompleto.{" "}
            <Link href={filtersHref({ drogaId: "" })} className="font-medium underline">
              Quitar ese filtro
            </Link>{" "}
            o elegí la droga en el buscador.
          </span>
        </p>
      ) : null}

      <div className="list-region">
        <span className="link-pending" aria-hidden />
        <div className="list-panel">
          <div className="list-toolbar">
            <p role="status">
              <span className="font-semibold text-zinc-900 tabular-nums">{numberFormat.format(result.total)}</span> {result.total === 1 ? "movimiento" : "movimientos"}
            </p>
          </div>

          {result.items.length === 0 ? (
            hayFiltros ? (
              <EmptyState
                icon={<SearchX className="size-5" />}
                title="Sin resultados"
                description="Ningún movimiento coincide con los filtros aplicados."
                action={
                  <Link href="/partidas/kardex" scroll={false} className="btn btn-secondary">
                    Limpiar filtros
                  </Link>
                }
              />
            ) : (
              <EmptyState icon={<ArrowLeftRight className="size-5" />} title="Todavía no hay movimientos de stock" />
            )
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col" className="hidden px-3 py-2 sm:table-cell">
                      Fecha
                    </th>
                    <th scope="col" className="px-2.5 py-2 sm:px-3">
                      Droga
                    </th>
                    <th scope="col" className="hidden px-3 py-2 sm:table-cell">
                      Lote
                    </th>
                    <th scope="col" className="px-2.5 py-2 sm:px-3">
                      Tipo
                    </th>
                    <th scope="col" className="px-2.5 py-2 text-right sm:px-3">
                      Cantidad
                    </th>
                    <th scope="col" className="hidden px-3 py-2 text-right sm:table-cell">
                      Saldo del lote
                    </th>
                    <th scope="col" className="hidden px-3 py-2 lg:table-cell">
                      Motivo
                    </th>
                    <th scope="col" className="hidden px-3 py-2 md:table-cell">
                      Registrado por
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {result.items.map((mov) => {
                    const { cantidad, saldo } = formatCantidadYSaldo(mov, catalogo);
                    return (
                    <tr key={mov.id}>
                      <td className="hidden whitespace-nowrap px-3 py-2.5 font-mono text-xs tabular-nums sm:table-cell">{formatFechaHora(mov.registradoEn, result.zonaHoraria)}</td>
                      <td className="px-2.5 py-2.5 sm:px-3">
                        <span className="font-medium text-zinc-900">{mov.drogaNombre}</span>
                        <span className="block font-mono text-xs text-zinc-500 sm:hidden">
                          Lote{" "}
                          <Link href={`/partidas/${mov.partidaId}`} className="underline-offset-2 hover:underline">
                            {mov.lote}
                          </Link>
                        </span>
                        <span className="block text-xs text-zinc-400 tabular-nums sm:hidden">{formatFechaHora(mov.registradoEn, result.zonaHoraria)}</span>
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-2.5 font-mono sm:table-cell">
                        <Link href={`/partidas/${mov.partidaId}`} className="font-semibold underline-offset-2 hover:underline">
                          {mov.lote}
                        </Link>
                      </td>
                      <td className="px-2.5 py-2.5 sm:px-3">
                        <ToneBadge tone={TONO_TIPO[mov.tipo] ?? "neutral"}>{etiquetaDe(TIPO_MOVIMIENTO_LABELS, mov.tipo)}</ToneBadge>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-mono tabular-nums sm:px-3">
                        <Cantidad valor={cantidad} />
                        <span className="block text-xs text-zinc-500 sm:hidden">
                          Saldo <Cantidad valor={saldo} />
                        </span>
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums text-zinc-600 sm:table-cell">
                        <Cantidad valor={saldo} />
                      </td>
                      <td className="hidden px-3 py-2.5 lg:table-cell">{mov.motivoAjuste ? etiquetaDe(MOTIVO_AJUSTE_LABELS, mov.motivoAjuste) : (mov.observacion ?? <span className="text-zinc-400">-</span>)}</td>
                      <td className="hidden px-3 py-2.5 md:table-cell">
                        {mov.registradoPorNombre} {mov.registradoPorApellido}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <Pagination page={page} pageSize={PAGE_SIZE} total={result.total} hrefFor={pageHref} label="Paginación de kardex" />
        </div>
      </div>
    </div>
  );
}
