"use client";

import { TriangleAlert } from "lucide-react";
import { ToneBadge } from "@/shared/ui/status-badge";
import { formatCantidadesFila, formatNumero, type CatalogoUnidades } from "@/shared/format/cantidad";
import { formatPotencia } from "@/shared/format/potencia";
import { formatVencimientoLote } from "@/shared/format/fecha";
import type { DatosConfirmacion, LineaPantalla } from "@/modules/preparaciones/application/datos-confirmacion";
import { partidasCompatiblesConLinea, requiereElegirPartida } from "@/modules/preparaciones/domain/reparto-linea";
import { ordenarParaConsumo } from "@/modules/stock/domain/reparto";
import { estadoVencimientoPartida, textoPorVencer } from "@/modules/stock/domain/vencimiento-partida";

export function ElegirLotes({
  linea,
  esManual,
  elegidas,
  onChange,
  catalogo,
  datos,
}: {
  linea: LineaPantalla;
  esManual: boolean;
  elegidas: readonly string[];
  onChange: (ids: string[]) => void;
  catalogo: CatalogoUnidades;
  datos: DatosConfirmacion;
}) {
  const candidatas = esManual ? linea.partidasElegibles : partidasCompatiblesConLinea(linea.partidasElegibles, linea.unidad.tipoMagnitud);
  const partidas = ordenarParaConsumo(candidatas, datos.jornadaActual);
  const disponibles = formatCantidadesFila(
    partidas.map((p) => p.cantidadDisponible),
    linea.unidadStock,
    catalogo,
  );
  const ayudaId = `partidas_${linea.id}_ayuda`;
  return (
    <div className="flex flex-col gap-2" role="group" aria-describedby={ayudaId}>
      {requiereElegirPartida(candidatas, esManual) ? (
        <div role="note" className="alert alert-warn">
          <TriangleAlert aria-hidden />
          <p id={ayudaId}>
            Las partidas de esta droga tienen distinta pureza: la cantidad a pesar depende del lote. Marcá el lote del que vas a pesar; si marcás varios, se termina el primero
            y el resto sale del siguiente.
          </p>
        </div>
      ) : (
        <p id={ayudaId} className="text-xs text-zinc-500">
          Lote del que vas a pesar (por defecto, el que se usa primero). Si marcás varios, se termina el primero y el resto sale del siguiente.
        </p>
      )}
      <ul className="flex flex-col gap-1.5">
        {partidas.map((partida, i) => {
          const disponible = disponibles[i]!;
          const vencimiento = estadoVencimientoPartida(partida.fechaVencimiento, datos.jornadaActual, datos.diasAlertaVencimiento);
          return (
            <li key={partida.id}>
              <label className="@container choice-row cursor-pointer">
                <input
                  type="checkbox"
                  name={`partidas_${linea.id}`}
                  value={partida.id}
                  checked={elegidas.includes(partida.id)}
                  onChange={(event) => {
                    const marcada = event.target.checked;
                    onChange(marcada ? [...elegidas, partida.id] : elegidas.filter((id) => id !== partida.id));
                  }}
                />
                <span className="grid min-w-0 flex-1 gap-x-6 gap-y-1 @3xl:flex-none @3xl:grid-cols-[9rem_10rem_10rem]">
                  <span className="truncate">
                    <span className="text-zinc-500">Lote </span>
                    <span className="font-mono font-medium text-zinc-900">{partida.lote}</span>
                  </span>
                  <span className="flex justify-between gap-2 tabular-nums">
                    <span className="text-zinc-500">Vence</span>
                    <span className="text-zinc-900">{partida.fechaVencimiento ? formatVencimientoLote(partida.fechaVencimiento) : "No vence"}</span>
                  </span>
                  <span className="flex justify-between gap-2 tabular-nums" title={disponible.exacto}>
                    <span className="text-zinc-500">Disponible</span>
                    <span className="font-mono text-zinc-900">{disponible.texto}</span>
                  </span>
                </span>
                <span className="flex min-w-0 flex-1 flex-wrap justify-end gap-1.5">
                  <ToneBadge tone="neutral">
                    {partida.actividadDeclarada != null
                      ? `${formatNumero(partida.actividadDeclarada)} U.I./g`
                      : formatPotencia(partida.potenciaDeclarada)}
                  </ToneBadge>
                  {partida.fechaApertura ? <ToneBadge tone="neutral">Abierta</ToneBadge> : null}
                  {vencimiento === "POR_VENCER" && partida.fechaVencimiento ? <ToneBadge tone="warn">{textoPorVencer(partida.fechaVencimiento, datos.jornadaActual)}</ToneBadge> : null}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
