"use client";

import { Plus } from "lucide-react";
import type { UnidadOpcion } from "@/modules/drogas/ui/droga-form";
import { Combobox, type ComboboxOption } from "@/shared/ui/combobox";
import { NumeroInput } from "@/shared/ui/numero-input";
import { RecordarSinonimoSwitch } from "@/shared/ui/recordar-sinonimo-switch";
import { ToneBadge, type BadgeTone } from "@/shared/ui/status-badge";
import { formatFechaIso } from "@/shared/format/fecha";
import { formatearCostoUnitario } from "@/shared/format/monto";
import { fieldLabel } from "@/shared/labels/field-labels";
import {
  ESTADO_FILA_LISTA_LABELS,
  type ContextoEvaluacionLista,
  type EstadoFilaLista,
  type EvaluacionFilaLista,
  type VistaPreviaLista,
} from "../../domain/importacion-lista";
import { etiquetaPrecio } from "../../domain/presentacion";
import type { DrogaOpcionCosto, UnidadOpcionCosto } from "../costo-form";
import { AYUDA_ESTADO, type ErroresPorFila, type FilaEditable } from "./importar-lista.utils";

export const TONO_ESTADO: Readonly<Record<EstadoFilaLista, BadgeTone>> = {
  ASOCIADA: "success",
  SIN_ASOCIAR: "warn",
  DUPLICADA: "danger",
  PRECIO_INVALIDO: "danger",
  MAS_ANTIGUA: "warn",
  SIN_CAMBIOS: "neutral",
  OMITIDA_PRESENTACION: "neutral",
  OMITIDA_UNIDAD: "neutral",
  OMITIDA: "neutral",
};

export function etiquetaVariacion(pct: string): string {
  return `${pct.startsWith("-") ? "" : "+"}${pct.replace(".", ",")} %`;
}

export interface FilaListaProps {
  i: number;
  vista: VistaPreviaLista;
  filas: readonly FilaEditable[];
  evaluaciones: readonly EvaluacionFilaLista[];
  erroresServidor: ErroresPorFila;
  drogas: readonly DrogaOpcionCosto[];
  unidades: readonly UnidadOpcionCosto[];
  contexto: ContextoEvaluacionLista;
  buscarDrogas: (query: string) => Promise<readonly ComboboxOption[]>;
  unidadesAltaDroga: UnidadOpcion[] | null;
  conDatosDeLista: boolean;
  elegirDroga: (indice: number, droga: ComboboxOption | null, conocida?: DrogaOpcionCosto) => void;
  setAltaFila: (indice: number | null) => void;
  recordable: (i: number) => boolean;
  editar: (indice: number, cambios: Partial<FilaEditable>) => void;
}

export function FilaLista({
  i,
  vista,
  filas,
  evaluaciones,
  erroresServidor,
  drogas,
  unidades,
  contexto,
  buscarDrogas,
  unidadesAltaDroga,
  conDatosDeLista,
  elegirDroga,
  setAltaFila,
  recordable,
  editar,
}: FilaListaProps) {
  const original = vista.filas[i]!;
  const fila = filas[i]!;
  const evaluacion = evaluaciones[i]!;
  const marcas = erroresServidor.get(i);
  const esPresentacion = original.presentacion !== null;
  const drogaElegida = fila.droga ? drogas.find((d) => d.id === fila.droga!.value) : undefined;
  const unidadesDeLaDroga = drogaElegida ? unidades.filter((u) => u.vigente && u.tipoMagnitud === drogaElegida.tipoMagnitud) : [];
  const simboloUnidad = unidades.find((u) => u.id === fila.unidadPrecioId)?.simbolo;
  const vigente = fila.droga ? (contexto.vigentePorDroga.get(fila.droga.value) ?? null) : null;
  const atenuada = evaluacion.estado === "OMITIDA" || evaluacion.estado === "OMITIDA_PRESENTACION" || evaluacion.estado === "OMITIDA_UNIDAD";
  // Keep list's own unit selectable even across magnitudes so the row stays OMITIDA_UNIDAD.
  const unidadLista = original.unidadListaId && !unidadesDeLaDroga.some((u) => u.id === original.unidadListaId) ? unidades.find((u) => u.id === original.unidadListaId) : undefined;
  return (
    <tr className={marcas ? "bg-red-50 dark:bg-red-950" : atenuada ? "text-zinc-500" : undefined}>
      <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums text-zinc-500">{original.numeroFila}</td>
      <td className="px-3 py-2.5">
        <ToneBadge tone={TONO_ESTADO[evaluacion.estado]} title={AYUDA_ESTADO[evaluacion.estado]}>
          {ESTADO_FILA_LISTA_LABELS[evaluacion.estado]}
        </ToneBadge>
      </td>
      <td className="px-3 py-2.5">
        <span className={atenuada ? "line-through" : "font-medium text-zinc-900"}>{original.descripcion}</span>
        {esPresentacion ? <span className="block text-xs text-zinc-500">Presentación: {original.presentacion}</span> : null}
        {evaluacion.mensaje && !esPresentacion ? <span className="block text-xs text-zinc-600">{evaluacion.mensaje}</span> : null}
        {marcas ? (
          <span role="alert" className="block text-xs font-medium text-red-700 dark:text-red-300">
            Revisá: {[...marcas].map((campo) => fieldLabel(campo)).join(", ")}
          </span>
        ) : null}
      </td>
      <td className="px-3 py-2.5">
        {esPresentacion ? (
          <span className="text-zinc-400">—</span>
        ) : (
          <>
            <Combobox
              id={`fila-${original.numeroFila}-droga`}
              label={`Droga de la fila ${original.numeroFila}`}
              hideLabel
              size="sm"
              placeholder="Buscar insumo"
              search={buscarDrogas}
              value={fila.droga}
              onChange={(droga) => elegirDroga(i, droga)}
              disabled={fila.omitida}
            />
            {unidadesAltaDroga && evaluacion.estado === "SIN_ASOCIAR" ? (
              <button type="button" className="btn btn-secondary btn-sm mt-1.5" aria-haspopup="dialog" onClick={() => setAltaFila(i)}>
                <Plus className="size-3.5" aria-hidden />
                Nuevo insumo
              </button>
            ) : null}
            {recordable(i) ? (
              <RecordarSinonimoSwitch
                className="mt-1.5"
                texto={original.descripcion}
                drogaNombre={fila.droga?.label}
                checked={fila.recordar}
                onChange={(recordar) => editar(i, { recordar })}
              />
            ) : null}
          </>
        )}
      </td>
      <td className="px-3 py-2.5">
        {esPresentacion ? null : (
          <select
            aria-label={`Unidad del precio de la fila ${original.numeroFila}`}
            className="input input-sm"
            aria-invalid={marcas?.has("unidadPrecioId") ? true : undefined}
            disabled={!drogaElegida || fila.omitida}
            value={fila.unidadPrecioId}
            onChange={(e) => editar(i, { unidadPrecioId: e.target.value })}
          >
            <option value="">{drogaElegida ? "Elegí" : "—"}</option>
            {unidadesDeLaDroga.map((u) => (
              <option key={u.id} value={u.id}>
                {u.simbolo}
              </option>
            ))}
            {unidadLista ? <option value={unidadLista.id}>{unidadLista.simbolo} (de la lista)</option> : null}
          </select>
        )}
        {!esPresentacion && original.um !== null ? (
          <span className="block text-xs text-zinc-500">
            Lista: {original.um}
            {original.porMillar ? " (por millar: precio ÷ 1000)" : ""}
          </span>
        ) : null}
      </td>
      <td className="px-3 py-2.5">
        {esPresentacion ? null : (
          <NumeroInput
            aria-label={`Precio de la fila ${original.numeroFila}`}
            className="input input-sm w-28 font-mono"
            aria-invalid={marcas?.has("precioInformado") || evaluacion.estado === "PRECIO_INVALIDO" ? true : undefined}
            disabled={fila.omitida}
            value={fila.precio}
            onValueChange={(valor) => editar(i, { precio: valor })}
          />
        )}
      </td>
      {conDatosDeLista ? (
        <td className="whitespace-nowrap px-3 py-2.5 text-[0.8125rem]" title="Exento: 0 %. Gravado: la alícuota del costo vigente o la de Parámetros.">
          {esPresentacion ? null : original.alicuotaIva === "0" ? "Exento" : "Gravado"}
        </td>
      ) : null}
      <td className="whitespace-nowrap px-3 py-2.5 text-[0.8125rem]">
        {esPresentacion || !fila.droga ? (
          <span className="text-zinc-400">—</span>
        ) : (
          <>
            <span className="block text-zinc-500">
              {vigente ? `${etiquetaPrecio(vigente.precioInformado, vigente.unidadPrecioSimbolo)} · ${formatFechaIso(vigente.fechaPrecio)}` : "Sin costo vigente"}
            </span>
            <span className="block font-mono tabular-nums text-zinc-900">
              {evaluacion.precioCanonico && simboloUnidad ? `→ $ ${formatearCostoUnitario(evaluacion.precioCanonico)} / ${simboloUnidad}` : "→ —"}
            </span>
            {evaluacion.variacionPct ? (
              <ToneBadge tone={evaluacion.variacionAlta ? "warn" : "neutral"} title={evaluacion.variacionAlta ? "Variación mayor al 50 %: revisá el precio." : "Variación respecto del costo vigente."}>
                {etiquetaVariacion(evaluacion.variacionPct)}
              </ToneBadge>
            ) : null}
          </>
        )}
      </td>
      <td className="px-3 py-2.5 text-right">
        {esPresentacion ? null : (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => editar(i, { omitida: !fila.omitida })}>
            {fila.omitida ? "Incluir" : "Omitir"}
          </button>
        )}
      </td>
    </tr>
  );
}
