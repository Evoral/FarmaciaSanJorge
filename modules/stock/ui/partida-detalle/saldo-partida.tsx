import { formatNumero, type CantidadFormateada } from "@/shared/format/cantidad";
import { Cantidad } from "@/shared/ui/cantidad";
import { StatusBadge, ToneBadge } from "@/shared/ui/status-badge";
import { dec } from "@/shared/decimal";
import { formatFechaHora, formatVencimientoLote } from "@/shared/format/fecha";
import type { PartidaDetalle } from "@/modules/stock/application/get-partida";
import type { KardexMovimientosResult } from "@/modules/stock/application/kardex-movimientos";

export function SaldoPartida({
  disponible,
  inicial,
  partida,
  reservada,
  reanalizada,
  tieneSaldo,
  vencida,
  porVencer,
  kardex,
}: {
  disponible: CantidadFormateada | undefined;
  inicial: CantidadFormateada | undefined;
  partida: PartidaDetalle;
  reservada: CantidadFormateada | undefined;
  reanalizada: boolean;
  tieneSaldo: boolean;
  vencida: boolean;
  porVencer: boolean;
  kardex: KardexMovimientosResult;
}) {
  return (
    <section className="panel" aria-labelledby="saldo-heading">
      <div className="p-5">
        <h2 id="saldo-heading" className="text-xs text-zinc-500">
          Saldo disponible
        </h2>
        <p className="mt-1 font-mono text-3xl font-semibold tracking-tight text-zinc-900 tabular-nums">
          <Cantidad valor={disponible!} />
        </p>
        <p className="mt-1 text-xs text-zinc-500">
          de <Cantidad valor={inicial!} /> ingresados
        </p>
        {partida.cantidadReservada !== "0" ? (
          <p className="mt-2 text-xs text-zinc-600">
            Reservado en preparación: <Cantidad valor={reservada!} />
            {partida.recetasConReserva.length > 0 ? ` (receta ${partida.recetasConReserva.map((n) => `Nº ${n}`).join(", ")})` : null}
          </p>
        ) : null}
        {/* The figures above are rounded to a readable unit: the exact balance, in the droga's unidad base. */}
        <dl className="summary-dl mt-3 rounded-md border border-zinc-200 bg-zinc-50 p-3 text-xs">
          <dt>Saldo exacto</dt>
          <dd className="font-mono tabular-nums">
            {formatNumero(partida.cantidadDisponible, 4)} {partida.unidadBaseSimbolo}
          </dd>
          {partida.potenciaDeclarada !== null && !dec(partida.potenciaDeclarada).equals(100) ? (
            <>
              <dt>Principio activo</dt>
              <dd className="font-mono tabular-nums">
                {formatNumero(dec(partida.cantidadDisponible).times(partida.potenciaDeclarada).dividedBy(100), 4)} {partida.unidadBaseSimbolo}
              </dd>
            </>
          ) : null}
          {partida.cantidadReservada !== "0" ? (
            <>
              <dt>Reservado</dt>
              <dd className="font-mono tabular-nums">
                {formatNumero(partida.cantidadReservada, 4)} {partida.unidadBaseSimbolo}
              </dd>
            </>
          ) : null}
        </dl>
      </div>
      <div className="border-t border-zinc-100 p-5">
        <dl className="summary-dl">
          <dt>Costo unitario</dt>
          <dd className="font-mono tabular-nums">{partida.costoUnitario}</dd>
          <dt>{partida.actividadDeclarada !== null ? "Actividad" : "Pureza"}</dt>
          <dd className="font-mono tabular-nums">
            {partida.actividadDeclarada !== null
              ? `${formatNumero(partida.actividadDeclarada, 6)} U.I./g`
              : partida.potenciaDeclarada !== null
                ? `${formatNumero(partida.potenciaDeclarada, 6)} %`
                : "No declarada (100 %)"}
          </dd>
          <dt>{reanalizada ? "Vencimiento vigente" : "Vencimiento"}</dt>
          <dd className="flex flex-wrap items-center justify-end gap-1.5 tabular-nums">
            {partida.fechaVencimientoVigente ? formatVencimientoLote(partida.fechaVencimientoVigente) : "No vence"}
            {tieneSaldo && vencida ? <StatusBadge estado="VENCIDA" /> : null}
            {tieneSaldo && porVencer ? <StatusBadge estado="POR_VENCER" /> : null}
            {reanalizada ? <ToneBadge tone="neutral">Reanalizada</ToneBadge> : null}
          </dd>
          {reanalizada && partida.fechaVencimiento ? (
            <>
              <dt>Vencimiento original</dt>
              <dd className="tabular-nums text-zinc-600">{formatVencimientoLote(partida.fechaVencimiento)}</dd>
            </>
          ) : null}
          <dt>Ingreso</dt>
          <dd className="tabular-nums">{formatFechaHora(partida.fechaIngreso, kardex.zonaHoraria)}</dd>
          <dt>Estado</dt>
          <dd>{partida.fechaApertura ? `Abierta (${formatFechaHora(partida.fechaApertura, kardex.zonaHoraria)})` : "Cerrada"}</dd>
        </dl>
      </div>
    </section>
  );
}
