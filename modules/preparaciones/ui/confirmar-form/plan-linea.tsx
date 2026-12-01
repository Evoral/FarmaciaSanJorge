"use client";

import { CircleAlert } from "lucide-react";
import { ToneBadge } from "@/shared/ui/status-badge";
import { formatCantidadesFila, formatNumero, type CatalogoUnidades } from "@/shared/format/cantidad";
import { formatPotencia } from "@/shared/format/potencia";
import { formatVencimientoLote } from "@/shared/format/fecha";
import type { DatosConfirmacion, LineaPantalla } from "@/modules/preparaciones/application/datos-confirmacion";
import { estadoVencimientoPartida, textoPorVencer } from "@/modules/stock/domain/vencimiento-partida";
import type { PlanDeLinea } from "../linea-pantalla.utils";

export function PlanLinea({
  linea,
  plan,
  esManual,
  esEquivalenciaManual,
  onUsarManual,
  catalogo,
  datos,
}: {
  linea: LineaPantalla;
  plan: PlanDeLinea;
  esManual: boolean;
  esEquivalenciaManual: boolean;
  onUsarManual?: () => void;
  catalogo: CatalogoUnidades;
  datos: DatosConfirmacion;
}) {
  if (plan === "elegir") return <p className="text-xs text-zinc-500">Elegí el lote del que vas a pesar para ver cuánto tomar.</p>;
  if (plan === null) {
    if (esManual) return <p className="text-xs text-zinc-500">Ingresá la cantidad real para ver de qué partidas se toma.</p>;
    return (
      <div className="alert alert-danger">
        <CircleAlert aria-hidden />
        <p>No se puede calcular de qué partidas se toma esta línea (unidad incompatible con el stock de la droga).</p>
      </div>
    );
  }
  if (!plan.ok) {
    const simboloFaltante = esEquivalenciaManual ? linea.unidadStock.simbolo : linea.unidadSimbolo;
    return (
      <div className="alert alert-danger">
        <CircleAlert aria-hidden />
        <div className="flex flex-1 flex-wrap items-center justify-between gap-2">
          <p>
            Stock insuficiente: faltan{" "}
            <strong className="font-mono">
              {formatNumero(plan.faltante)} {simboloFaltante}
            </strong>
            .
          </p>
          {onUsarManual ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onUsarManual}>
              Usar cantidad manual
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  // One display unit for every partida of the línea, so the quantities read side by side.
  const cantidades = formatCantidadesFila(
    plan.partes.map((p) => p.cantidad),
    linea.unidadStock,
    catalogo,
  );
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-zinc-500">{plan.partes.length === 1 ? "Se toma de esta partida:" : `Se toma de estas ${plan.partes.length} partidas, en este orden:`}</p>
      <ul className="flex flex-col gap-1.5">
        {plan.partes.map((parte, i) => {
          const partida = linea.partidasElegibles.find((p) => p.id === parte.partidaId);
          const vencimiento = partida ? estadoVencimientoPartida(partida.fechaVencimiento, datos.jornadaActual, datos.diasAlertaVencimiento) : null;
          const cantidad = cantidades[i]!;
          return (
            <li key={parte.partidaId} className="@container choice-row">
              {/* Fixed column widths (512px) so every row lines up -- only when the row itself fits them plus the badges. */}
              <span className="grid min-w-0 flex-1 gap-x-6 gap-y-1 @3xl:flex-none @3xl:grid-cols-[9rem_10rem_10rem]">
                <span className="truncate">
                  <span className="text-zinc-500">Lote </span>
                  <span className="font-mono font-medium text-zinc-900">{partida?.lote ?? "—"}</span>
                </span>
                <span className="flex justify-between gap-2 tabular-nums">
                  <span className="text-zinc-500">Vence</span>
                  <span className="text-zinc-900">{partida?.fechaVencimiento ? formatVencimientoLote(partida.fechaVencimiento) : "No vence"}</span>
                </span>
                <span className="flex justify-between gap-2 tabular-nums" title={cantidad.exacto}>
                  <span className="text-zinc-500">Tomar</span>
                  <span className="font-mono font-semibold text-zinc-900">{cantidad.texto}</span>
                </span>
              </span>
              <span className="flex min-w-0 flex-1 flex-wrap justify-end gap-1.5">
                {vencimiento === "POR_VENCER" && partida?.fechaVencimiento ? <ToneBadge tone="warn">{textoPorVencer(partida.fechaVencimiento, datos.jornadaActual)}</ToneBadge> : null}
                {partida?.reanalizada ? <ToneBadge tone="neutral">Reanalizada</ToneBadge> : null}
                {partida?.fechaApertura ? <ToneBadge tone="neutral">Abierta</ToneBadge> : null}
                {!linea.esEnraseManual && partida?.actividadDeclarada != null ? (
                  <ToneBadge tone="neutral">{formatNumero(partida.actividadDeclarada)} U.I./g</ToneBadge>
                ) : partida?.potenciaDeclarada && !linea.esEnraseManual ? (
                  <ToneBadge tone="neutral">{formatPotencia(partida.potenciaDeclarada)}</ToneBadge>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
