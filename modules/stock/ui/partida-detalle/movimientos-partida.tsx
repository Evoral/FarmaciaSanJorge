import { FlaskConical, History } from "lucide-react";
import type { CatalogoUnidades } from "@/shared/format/cantidad";
import { Cantidad } from "@/shared/ui/cantidad";
import { formatCantidadYSaldo } from "@/modules/stock/ui/cantidad-movimiento";
import { TIPO_MOVIMIENTO_LABELS, etiquetaDe } from "@/shared/labels/enum-labels";
import { EmptyState } from "@/shared/ui/empty-state";
import { ToneBadge } from "@/shared/ui/status-badge";
import { Pagination } from "@/shared/ui/pagination";
import { formatFechaHora, formatVencimientoLote } from "@/shared/format/fecha";
import { ReanalisisDialog } from "@/modules/stock/ui/acciones-dt-partida";
import type { PartidaDetalle } from "@/modules/stock/application/get-partida";
import type { KardexMovimientosResult } from "@/modules/stock/application/kardex-movimientos";

function Vacio({ label }: { label: string }) {
  return (
    <span className="text-zinc-400">
      -<span className="sr-only">{label}</span>
    </span>
  );
}

export function KardexPartida({
  kardex,
  catalogo,
  page,
  KARDEX_PAGE_SIZE,
  kardexPageHref,
}: {
  kardex: KardexMovimientosResult;
  catalogo: CatalogoUnidades;
  page: number;
  KARDEX_PAGE_SIZE: number;
  kardexPageHref: (targetPage: number) => string;
}) {
  return (
    <section aria-labelledby="kardex-heading" className="panel min-w-0">
      <div className="panel-header">
        <h2 id="kardex-heading">Kardex de movimientos</h2>
        <p>Cada ingreso, consumo y ajuste de esta partida.</p>
      </div>
      {kardex.items.length === 0 ? (
        <EmptyState icon={<History className="size-5" />} title="Sin movimientos registrados" />
      ) : (
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col" className="hidden px-5 py-2 sm:table-cell">
                  Fecha
                </th>
                <th scope="col" className="px-3 py-2">
                  Tipo
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Cantidad
                </th>
                <th scope="col" className="hidden px-3 py-2 text-right sm:table-cell">
                  Saldo
                </th>
                <th scope="col" className="hidden px-3 py-2 md:table-cell">
                  Motivo
                </th>
                <th scope="col" className="hidden px-5 py-2 lg:table-cell">
                  Registrado / autorizado
                </th>
              </tr>
            </thead>
            <tbody>
              {kardex.items.map((mov) => {
                const { cantidad, saldo } = formatCantidadYSaldo(mov, catalogo);
                return (
                <tr key={mov.id}>
                  <td className="hidden whitespace-nowrap px-5 py-2.5 tabular-nums sm:table-cell">{formatFechaHora(mov.registradoEn, kardex.zonaHoraria)}</td>
                  <td className="px-3 py-2.5">
                    <ToneBadge tone="neutral">{etiquetaDe(TIPO_MOVIMIENTO_LABELS, mov.tipo)}</ToneBadge>
                    {mov.motivoAjuste ?? mov.observacion ? (
                      <span className="mt-1 block max-w-[16rem] break-words text-xs text-zinc-600 md:hidden">{mov.motivoAjuste ?? mov.observacion}</span>
                    ) : null}
                    <span className="mt-0.5 block text-xs text-zinc-400 tabular-nums sm:hidden">{formatFechaHora(mov.registradoEn, kardex.zonaHoraria)}</span>
                    <span className="mt-0.5 block text-xs text-zinc-500 lg:hidden">
                      {mov.registradoPorNombre} {mov.registradoPorApellido}
                      {mov.autorizadoPorNombre ? ` · Aut. ${mov.autorizadoPorNombre} ${mov.autorizadoPorApellido}` : ""}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono font-medium text-zinc-900 tabular-nums">
                    <Cantidad valor={cantidad} />
                    <span className="block text-xs font-normal text-zinc-500 sm:hidden">
                      Saldo <Cantidad valor={saldo} />
                    </span>
                  </td>
                  <td className="hidden whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums text-zinc-600 sm:table-cell">
                    <Cantidad valor={saldo} />
                  </td>
                  <td className="hidden max-w-[28ch] break-words px-3 py-2.5 text-zinc-700 md:table-cell">
                    {mov.motivoAjuste ?? mov.observacion ?? <Vacio label="Sin motivo" />}
                  </td>
                  <td className="hidden px-5 py-2.5 text-xs lg:table-cell">
                    <span className="block text-zinc-900">
                      {mov.registradoPorNombre} {mov.registradoPorApellido}
                    </span>
                    {mov.autorizadoPorNombre ? (
                      <span className="block text-zinc-500">
                        Autorizó {mov.autorizadoPorNombre} {mov.autorizadoPorApellido}
                      </span>
                    ) : null}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={page} pageSize={KARDEX_PAGE_SIZE} total={kardex.total} hrefFor={kardexPageHref} label="Paginación del kardex" />
    </section>
  );
}

export function ReanalisisPartida({
  dtPuedeActuar,
  vencida,
  porVencer,
  partida,
  partidaNombre,
  kardex,
}: {
  dtPuedeActuar: boolean;
  vencida: boolean;
  porVencer: boolean;
  partida: PartidaDetalle;
  partidaNombre: string;
  kardex: KardexMovimientosResult;
}) {
  return (
    <section aria-labelledby="reanalisis-heading" className="panel min-w-0">
      <div className="panel-header flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="reanalisis-heading">Reanálisis</h2>
          <p>Cada reanálisis fija un nuevo vencimiento vigente; el vencimiento original no cambia.</p>
        </div>
        {dtPuedeActuar && !vencida && !porVencer ? (
          <ReanalisisDialog partidaId={partida.id} partidaNombre={partidaNombre} jornadaActual={partida.jornadaActual} destacado={false} />
        ) : null}
      </div>
      {partida.reanalisis.length === 0 ? (
        <EmptyState icon={<FlaskConical className="size-5" />} title="Sin reanálisis registrados" />
      ) : (
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col" className="hidden px-5 py-2 md:table-cell">
                  Registrado
                </th>
                <th scope="col" className="hidden px-3 py-2 sm:table-cell">
                  Vencimiento anterior
                </th>
                <th scope="col" className="px-3 py-2">
                  Nuevo vencimiento
                </th>
                <th scope="col" className="px-3 py-2">
                  Respaldo / motivo
                </th>
                <th scope="col" className="hidden px-5 py-2 lg:table-cell">
                  Director Técnico
                </th>
              </tr>
            </thead>
            <tbody>
              {partida.reanalisis.map((r) => (
                <tr key={r.id}>
                  <td className="hidden whitespace-nowrap px-5 py-2.5 tabular-nums md:table-cell">{formatFechaHora(r.registradoEn, kardex.zonaHoraria)}</td>
                  <td className="hidden whitespace-nowrap px-3 py-2.5 tabular-nums text-zinc-600 sm:table-cell">{formatVencimientoLote(r.fechaVencimientoAnterior)}</td>
                  <td className="px-3 py-2.5">
                    <span className="block whitespace-nowrap font-medium tabular-nums text-zinc-900">{formatVencimientoLote(r.fechaReanalisis)}</span>
                    <span className="block whitespace-nowrap text-xs tabular-nums text-zinc-500 sm:hidden">antes {formatVencimientoLote(r.fechaVencimientoAnterior)}</span>
                    <span className="block whitespace-nowrap text-xs tabular-nums text-zinc-500 md:hidden">{formatFechaHora(r.registradoEn, kardex.zonaHoraria)}</span>
                  </td>
                  <td className="max-w-[32ch] break-words px-3 py-2.5 text-zinc-700">
                    {r.respaldo ? <span className="block">{r.respaldo}</span> : null}
                    {r.motivo ? <span className="block text-xs text-zinc-500">{r.motivo}</span> : null}
                    {r.respaldo || r.motivo ? null : <Vacio label="Sin respaldo ni motivo" />}
                    <span className="mt-0.5 block text-xs text-zinc-500 lg:hidden">
                      DT: {r.registradoPorNombre} {r.registradoPorApellido}
                    </span>
                  </td>
                  <td className="hidden px-5 py-2.5 text-xs text-zinc-900 lg:table-cell">
                    {r.registradoPorNombre} {r.registradoPorApellido}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
