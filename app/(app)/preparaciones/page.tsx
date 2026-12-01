/**
 * `/preparaciones` (openspec/specs/reserva-stock-preparacion/spec.md):
 * - Pendientes is oldest-first without UI re-sorting so no receta is skipped.
 * - En curso keeps `?estado=INICIADA` so existing links stay valid.
 * - Confirming is not offered inline because it is irreversible and requires vencimiento + re-auth.
 * - Search fields size to the filter section (`@container`), and tables hide secondary columns on small screens
 *   instead of duplicating client forms.
 */
import Link from "next/link";
import { CircleCheck, CircleOff, Hourglass, Inbox, SearchX, X } from "lucide-react";
import type { ReactNode } from "react";
import { requireSession } from "@/shared/auth/session";
import { can } from "@/shared/auth/authorize";
import { listPreparaciones } from "@/modules/preparaciones/application/list-preparaciones";
import type { ListPreparacionesOutput } from "@/modules/preparaciones/application/list-preparaciones";
import { listRecetasPendientes } from "@/modules/preparaciones/application/list-recetas-pendientes";
import type { ListRecetasPendientesOutput } from "@/modules/preparaciones/application/list-recetas-pendientes";
import { listRecetasEnCurso } from "@/modules/preparaciones/application/list-recetas-en-curso";
import type { ListRecetasEnCursoOutput } from "@/modules/preparaciones/application/list-recetas-en-curso";
import {
  PESTANAS_PREPARACIONES,
  PESTANA_PREPARACIONES_POR_DEFECTO,
  hrefPreparaciones,
  parsearFiltrosPreparaciones,
} from "@/modules/preparaciones/domain/listado";
import type { FiltrosPreparaciones } from "@/modules/preparaciones/domain/listado";
import { getHojaParaImprimir } from "@/modules/etiqueta-tamanos/application/get-hoja-para-imprimir";
import { listTamanosParaImprimir } from "@/modules/etiqueta-tamanos/application/list-tamanos-para-imprimir";
import { getFondoEtiquetaParaImprimir } from "@/modules/etiqueta-tamanos/application/get-fondo-etiqueta";
import { HOJA_PREDETERMINADA } from "@/modules/etiqueta-tamanos/domain/etiqueta-hoja";
import { TablaPreparaciones } from "@/modules/preparaciones/ui/listado/tabla-preparaciones";
import { TablaEnCurso, TablaPendientes } from "@/modules/preparaciones/ui/listado/tablas-recetas";
import { FILTROS_PAGO_RECETA, FILTRO_PAGO_RECETA_LABELS } from "@/modules/recetas/domain/pago";
import { DateRangeField } from "@/shared/ui/date-range-field";
import { FilterForm } from "@/shared/ui/filter-form";
import { FilterDrawer } from "@/shared/ui/filter-drawer";
import { SearchField } from "@/shared/ui/search-field";
import { PageHeader } from "@/shared/ui/page-header";
import { TabNav } from "@/shared/ui/tab-nav";
import { EmptyState } from "@/shared/ui/empty-state";
import { Pagination } from "@/shared/ui/pagination";
import { Toaster } from "@/shared/ui/toast";

const PAGE_SIZE = 20;

interface PreparacionesPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

type Lista =
  | { pestana: "PENDIENTE"; result: ListRecetasPendientesOutput }
  | { pestana: "INICIADA"; result: ListRecetasEnCursoOutput }
  | { pestana: "CONFIRMADA" | "DESCARTADA"; result: ListPreparacionesOutput };

const ETIQUETA_FECHAS: Record<Lista["pestana"], string> = {
  PENDIENTE: "Ingresada",
  INICIADA: "Tomada",
  CONFIRMADA: "Iniciada",
  DESCARTADA: "Iniciada",
};

/** Empty state per tab when no filter narrows the list. */
const VACIO: Record<Lista["pestana"], { icon: ReactNode; title: string; description: string }> = {
  PENDIENTE: { icon: <Inbox className="size-5" />, title: "No hay recetas esperando", description: "Las recetas cargadas en mostrador aparecen acá para tomarlas, la más antigua primero." },
  INICIADA: { icon: <Hourglass className="size-5" />, title: "No hay recetas en curso", description: "Al tomar una receta pendiente, aparece acá hasta que se confirmen todos sus ítems." },
  CONFIRMADA: { icon: <CircleCheck className="size-5" />, title: "Todavía no hay preparaciones confirmadas", description: "Las preparaciones confirmadas aparecen acá para generar e imprimir su etiqueta." },
  DESCARTADA: { icon: <CircleOff className="size-5" />, title: "No hay preparaciones descartadas", description: "Las preparaciones descartadas quedan registradas acá." },
};

const numberFormat = new Intl.NumberFormat("es-AR");

/** `2026-09-01` -> `01/09/2026` (filters are already validated as ISO dates). */
function isoToDisplay(value: string): string {
  const [y, m, d] = value.split("-");
  return `${d}/${m}/${y}`;
}

export default async function PreparacionesPage({ searchParams }: PreparacionesPageProps) {
  const session = await requireSession();
  const filtros = parsearFiltrosPreparaciones(await searchParams);
  const comunes = {
    numeroInterno: filtros.numero,
    desde: filtros.desde,
    hasta: filtros.hasta,
    paciente: filtros.paciente,
    medico: filtros.medico,
    pago: filtros.pago,
    ingresoDesde: filtros.ingresoDesde,
    ingresoHasta: filtros.ingresoHasta,
    prescripcionDesde: filtros.prescripcionDesde,
    prescripcionHasta: filtros.prescripcionHasta,
    page: filtros.page,
    pageSize: PAGE_SIZE,
  };
  let lista: Lista;
  if (filtros.estado === "PENDIENTE") {
    lista = { pestana: "PENDIENTE", result: await listRecetasPendientes(comunes) };
  } else if (filtros.estado === "INICIADA") {
    lista = { pestana: "INICIADA", result: await listRecetasEnCurso(comunes) };
  } else {
    lista = { pestana: filtros.estado, result: await listPreparaciones({ ...comunes, estado: filtros.estado, sinEtiquetaImpresa: filtros.sinEtiquetaImpresa }) };
  }
  const total = lista.result.total;
  const esConfirmadas = filtros.estado === "CONFIRMADA";
  // The sizes and the sheet of the "Seleccionar tamaño y posición" dialog are read ONCE for the whole table (only when someone can print).
  const puedeImprimirEtiqueta = can(session, "etiquetas.imprimir");
  const [tamanos, hoja, fondoConfig] =
    esConfirmadas && puedeImprimirEtiqueta
      ? await Promise.all([listTamanosParaImprimir(), getHojaParaImprimir(), getFondoEtiquetaParaImprimir()])
      : [[], HOJA_PREDETERMINADA, null];
  const etiquetaFechas = ETIQUETA_FECHAS[lista.pestana];
  const conIngreso = lista.pestana !== "PENDIENTE";
  const activeDrawerFilters = [
    filtros.desde,
    filtros.hasta,
    filtros.pago,
    filtros.ingresoDesde,
    filtros.ingresoHasta,
    filtros.prescripcionDesde,
    filtros.prescripcionHasta,
    filtros.sinEtiquetaImpresa,
  ].filter(Boolean).length;
  const hasActiveFilters = Boolean(filtros.numero || filtros.paciente || filtros.medico) || activeDrawerFilters > 0;

  const chips: { key: string; label: string; value?: string; remove: Partial<FiltrosPreparaciones> }[] = [];
  if (filtros.numero) chips.push({ key: "numero", label: "Nº de receta", value: filtros.numero, remove: { numero: undefined } });
  if (filtros.paciente) chips.push({ key: "paciente", label: "Paciente", value: filtros.paciente, remove: { paciente: undefined } });
  if (filtros.medico) chips.push({ key: "medico", label: "Médico", value: filtros.medico, remove: { medico: undefined } });
  if (filtros.pago) chips.push({ key: "pago", label: "Pago", value: FILTRO_PAGO_RECETA_LABELS[filtros.pago], remove: { pago: undefined } });
  if (filtros.desde) chips.push({ key: "desde", label: `${etiquetaFechas} desde`, value: isoToDisplay(filtros.desde), remove: { desde: undefined } });
  if (filtros.hasta) chips.push({ key: "hasta", label: `${etiquetaFechas} hasta`, value: isoToDisplay(filtros.hasta), remove: { hasta: undefined } });
  if (filtros.ingresoDesde) chips.push({ key: "ingresoDesde", label: "Ingreso desde", value: isoToDisplay(filtros.ingresoDesde), remove: { ingresoDesde: undefined } });
  if (filtros.ingresoHasta) chips.push({ key: "ingresoHasta", label: "Ingreso hasta", value: isoToDisplay(filtros.ingresoHasta), remove: { ingresoHasta: undefined } });
  if (filtros.prescripcionDesde) chips.push({ key: "prescripcionDesde", label: "Prescripción desde", value: isoToDisplay(filtros.prescripcionDesde), remove: { prescripcionDesde: undefined } });
  if (filtros.prescripcionHasta) chips.push({ key: "prescripcionHasta", label: "Prescripción hasta", value: isoToDisplay(filtros.prescripcionHasta), remove: { prescripcionHasta: undefined } });
  if (filtros.sinEtiquetaImpresa) chips.push({ key: "sinEtiqueta", label: "Sin etiqueta impresa", remove: { sinEtiquetaImpresa: false } });
  const sinFiltrosHref = hrefPreparaciones(filtros, {
    numero: undefined,
    desde: undefined,
    hasta: undefined,
    paciente: undefined,
    medico: undefined,
    pago: undefined,
    ingresoDesde: undefined,
    ingresoHasta: undefined,
    prescripcionDesde: undefined,
    prescripcionHasta: undefined,
    sinEtiquetaImpresa: false,
    page: 1,
  });

  const resumen =
    lista.pestana === "PENDIENTE"
      ? total === 1
        ? "receta pendiente de preparación"
        : "recetas pendientes de preparación"
      : lista.pestana === "INICIADA"
        ? total === 1
          ? "receta en curso"
          : "recetas en curso"
        : total === 1
          ? "preparación encontrada"
          : "preparaciones encontradas";

  const vacio = VACIO[lista.pestana];
  const empty =
    total > 0 ? (
      <EmptyState
        icon={<SearchX className="size-5" />}
        title="Esta página no tiene resultados"
        description="Hay resultados, pero en páginas anteriores."
        action={
          <Link href={hrefPreparaciones(filtros, { page: 1 })} className="btn btn-secondary">
            Ir a la primera página
          </Link>
        }
      />
    ) : hasActiveFilters ? (
      <EmptyState
        icon={<SearchX className="size-5" />}
        title="Sin resultados"
        description="Nada coincide con los filtros aplicados en esta pestaña."
        action={
          <Link href={sinFiltrosHref} scroll={false} className="btn btn-secondary">
            Limpiar filtros
          </Link>
        }
      />
    ) : (
      <EmptyState icon={vacio.icon} title={vacio.title} description={vacio.description} />
    );

  return (
    <div className="page list-view">
      <PageHeader
        breadcrumbs={[{ label: "Inicio", href: "/" }, { label: "Preparaciones" }]}
        title="Preparaciones"
        description="La cola del laboratorio: recetas por tomar, en curso y preparaciones terminadas."
      />

      <TabNav
        label="Estado de las preparaciones"
        items={PESTANAS_PREPARACIONES.map((p) => ({
          key: p.estado,
          label: p.titulo,
          href: hrefPreparaciones(filtros, { estado: p.estado }),
          active: p.estado === filtros.estado,
          // Only the active tab is queried, so only it has a count.
          count: p.estado === filtros.estado ? total : undefined,
        }))}
      />

      <section aria-label="Búsqueda y filtros" className="@container mb-4">
        <FilterForm className="filter-bar" aria-label="Filtros de preparaciones" hasActiveFilters={false}>
          {filtros.estado !== PESTANA_PREPARACIONES_POR_DEFECTO ? <input type="hidden" name="estado" value={filtros.estado} /> : null}
          <SearchField
            id="numero"
            name="numero"
            label="Nº de receta"
            hideLabel
            defaultValue={filtros.numero ?? ""}
            placeholder="Buscar por Nº de receta"
            inputMode="numeric"
            className="min-w-0 flex-1 @4xl:w-56 @4xl:flex-none"
          />
          <SearchField
            id="paciente"
            name="paciente"
            label="Paciente"
            hideLabel
            defaultValue={filtros.paciente ?? ""}
            placeholder="Paciente o DNI"
            inputMode="search"
            className="min-w-0 flex-1 @4xl:w-56 @4xl:flex-none"
          />
          <SearchField
            id="medico"
            name="medico"
            label="Médico"
            hideLabel
            defaultValue={filtros.medico ?? ""}
            placeholder="Médico o matrícula"
            inputMode="search"
            className="min-w-0 flex-1 @4xl:w-56 @4xl:flex-none"
          />
          <FilterDrawer activeCount={activeDrawerFilters}>
            <div className="field">
              <label htmlFor="pago" className="field-label">
                Pago
              </label>
              <select id="pago" name="pago" defaultValue={filtros.pago ?? ""} className="input">
                <option value="">Todas</option>
                {FILTROS_PAGO_RECETA.map((valor) => (
                  <option key={valor} value={valor}>
                    {FILTRO_PAGO_RECETA_LABELS[valor]}
                  </option>
                ))}
              </select>
            </div>
            <DateRangeField id="fechas" label={etiquetaFechas} desdeName="desde" hastaName="hasta" desdeDefault={filtros.desde ?? ""} hastaDefault={filtros.hasta ?? ""} />
            {conIngreso ? (
              <DateRangeField id="ingreso" label="Ingreso" desdeName="ingresoDesde" hastaName="ingresoHasta" desdeDefault={filtros.ingresoDesde ?? ""} hastaDefault={filtros.ingresoHasta ?? ""} />
            ) : null}
            <DateRangeField
              id="prescripcion"
              label="Prescripción"
              desdeName="prescripcionDesde"
              hastaName="prescripcionHasta"
              desdeDefault={filtros.prescripcionDesde ?? ""}
              hastaDefault={filtros.prescripcionHasta ?? ""}
            />
            {esConfirmadas ? (
              <label className="toggle-switch">
                <input type="checkbox" role="switch" name="sinEtiqueta" value="1" defaultChecked={filtros.sinEtiquetaImpresa} />
                Sin etiqueta impresa
              </label>
            ) : null}
          </FilterDrawer>
        </FilterForm>

        {chips.length > 0 ? (
          <div className="filter-chips" role="group" aria-label="Filtros activos">
            {chips.map((chip) => (
              <span key={chip.key} className="chip">
                {chip.value ? (
                  <>
                    {chip.label}: <strong>{chip.value}</strong>
                  </>
                ) : (
                  <strong>{chip.label}</strong>
                )}
                <Link href={hrefPreparaciones(filtros, { ...chip.remove, page: 1 })} scroll={false} className="chip-remove" aria-label={`Quitar filtro ${chip.label}`}>
                  <X className="size-3" aria-hidden />
                </Link>
              </span>
            ))}
            {chips.length > 1 ? (
              <Link href={sinFiltrosHref} scroll={false} className="btn btn-ghost btn-sm">
                Limpiar filtros
              </Link>
            ) : null}
          </div>
        ) : null}
      </section>

      <div className="list-region">
        <span className="link-pending" aria-hidden />
        <div className="list-panel">
          <div className="list-toolbar">
            <p role="status">
              <span className="font-semibold text-zinc-900 tabular-nums">{numberFormat.format(total)}</span> {resumen}
            </p>
            {lista.pestana === "PENDIENTE" && lista.result.items.length > 0 ? <p className="text-xs">La más antigua primero</p> : null}
          </div>

          {lista.result.items.length === 0 ? (
            empty
          ) : lista.pestana === "PENDIENTE" ? (
            <TablaPendientes result={lista.result} puedeTomar={can(session, "preparaciones.iniciar")} />
          ) : lista.pestana === "INICIADA" ? (
            <TablaEnCurso result={lista.result} />
          ) : (
            <TablaPreparaciones
              result={lista.result}
              esConfirmadas={esConfirmadas}
              puedeGenerarEtiqueta={can(session, "etiquetas.generar")}
              puedeImprimirEtiqueta={puedeImprimirEtiqueta}
              puedeConfirmarEtiquetas={can(session, "preparaciones.confirmar") && can(session, "etiquetas.generar")}
              tamanos={tamanos}
              hoja={hoja}
              fondoConfig={fondoConfig}
            />
          )}

          <Pagination page={filtros.page} pageSize={PAGE_SIZE} total={total} hrefFor={(page) => hrefPreparaciones(filtros, { page })} label="Paginación de preparaciones" />
          <Toaster />
        </div>
      </div>
    </div>
  );
}
