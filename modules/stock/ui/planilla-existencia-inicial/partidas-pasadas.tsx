"use client";

import { useState, useRef } from "react";
import { ToneBadge } from "@/shared/ui/status-badge";
import { formatVencimientoLote } from "@/shared/format/fecha";
import type {
  PartidaExistenciaInicialView,
  DrogaFaltanCargarRaw,
} from "../../application/get-planilla-relevamiento";
import {
  DIALOG_CLASS,
  type OpcionConMagnitud,
  type OpcionSimple,
} from "./planilla.utils";
import { DialogCorregirPartidaContent } from "./corregir-partida-dialog";

export interface PartidasPasadasProps {
  partidas: PartidaExistenciaInicialView[];
  faltanCargar: DrogaFaltanCargarRaw[];
  drogas: OpcionConMagnitud[];
  proveedores: OpcionSimple[];
  unidades: OpcionConMagnitud[];
  dts: readonly { id: string; label: string }[];
  operadorEsDt: boolean;
  puedeCorregirPartida: boolean;
  puedeCorregirCosto: boolean;
  abierto: boolean;
}

export function PartidasPasadas({
  partidas,
  faltanCargar,
  drogas,
  proveedores,
  unidades,
  dts,
  operadorEsDt,
  puedeCorregirPartida,
  puedeCorregirCosto,
  abierto,
}: PartidasPasadasProps) {
  const [partidaACorregir, setPartidaACorregir] = useState<PartidaExistenciaInicialView | null>(null);
  const dialogCorreccionRef = useRef<HTMLDialogElement>(null);

  function abrirCorreccion(p: PartidaExistenciaInicialView) {
    setPartidaACorregir(p);
    dialogCorreccionRef.current?.showModal();
  }

  function cerrarCorreccion() {
    dialogCorreccionRef.current?.close();
    setPartidaACorregir(null);
  }

  return (
    <>
      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Partidas pasadas a stock ({partidas.length})
          </h2>
          <p className="text-xs text-zinc-500">
            Partidas creadas o sumadas durante el relevamiento inicial.
          </p>
        </div>

        {partidas.length === 0 ? (
          <div className="rounded-lg border border-dashed border-zinc-300 p-6 text-center text-sm text-zinc-500 dark:border-zinc-700">
            Todavía no se pasó ninguna partida a stock.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs font-semibold uppercase text-zinc-500 dark:border-zinc-800 dark:bg-zinc-800/50">
                <tr>
                  <th className="px-4 py-2.5">Droga</th>
                  <th className="px-4 py-2.5">Lote</th>
                  <th className="px-4 py-2.5">Proveedor</th>
                  <th className="px-4 py-2.5">Vencimiento</th>
                  <th className="px-4 py-2.5 text-right">Inicial</th>
                  <th className="px-4 py-2.5 text-right">Disponible</th>
                  <th className="px-4 py-2.5 text-center">Estado</th>
                  {abierto && (puedeCorregirPartida || puedeCorregirCosto) ? (
                    <th className="px-4 py-2.5 text-right">Acciones</th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {partidas.map((p) => (
                  <tr key={p.id} className="hover:bg-zinc-50/50 dark:hover:bg-zinc-800/30">
                    <td className="px-4 py-2.5 font-medium text-zinc-900 dark:text-zinc-100">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>{p.drogaNombre}</span>
                        {p.anulada ? (
                          <ToneBadge tone="neutral">Anulada</ToneBadge>
                        ) : null}
                        {p.sinCosto ? (
                          <span className="text-[10px] font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded px-1 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                            Sin costo
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-zinc-700 dark:text-zinc-300">
                      {p.lote}
                    </td>
                    <td className="px-4 py-2.5 text-zinc-600 dark:text-zinc-400">
                      {p.proveedorRazonSocial ?? "Sin proveedor"}
                    </td>
                    <td className="px-4 py-2.5 text-zinc-600 dark:text-zinc-400">
                      {p.fechaVencimiento ? formatVencimientoLote(p.fechaVencimiento) : "No vence"}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-zinc-900 dark:text-zinc-100">
                      {p.cantidadInicial} {p.unidadSimbolo}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-zinc-900 dark:text-zinc-100">
                      {p.cantidadDisponible} {p.unidadSimbolo}
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <ToneBadge tone={p.usada ? "warn" : "success"}>
                        {p.usada ? "En uso" : "Sin uso"}
                      </ToneBadge>
                    </td>
                    {abierto && (puedeCorregirPartida || puedeCorregirCosto) ? (
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => abrirCorreccion(p)}
                          className="btn btn-secondary btn-sm"
                        >
                          Corregir
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <dialog
        ref={dialogCorreccionRef}
        onClose={cerrarCorreccion}
        className={DIALOG_CLASS}
        aria-labelledby="dialog-corregir-partida-titulo"
      >
        {partidaACorregir ? (
          <DialogCorregirPartidaContent
            partida={partidaACorregir}
            drogas={drogas}
            proveedores={proveedores}
            unidades={unidades}
            dts={dts}
            operadorEsDt={operadorEsDt}
            puedeCorregirCosto={puedeCorregirCosto}
            puedeCorregirPartida={puedeCorregirPartida}
            onClose={cerrarCorreccion}
          />
        ) : null}
      </dialog>

      <section className="flex flex-col gap-2 rounded-lg border border-zinc-200 bg-zinc-50/50 p-4 dark:border-zinc-800 dark:bg-zinc-800/20">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Faltan cargar ({faltanCargar.length})
          </h2>
          <span className="text-xs text-zinc-500">Informativo: no bloquea el relevamiento</span>
        </div>
        <p className="text-xs text-zinc-500">
          Drogas activas sin partida de existencia inicial y sin filas en la planilla.
        </p>
        {faltanCargar.length === 0 ? (
          <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
            Todas las drogas activas tienen existencia inicial o están en la planilla.
          </p>
        ) : (
          <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto pt-1" tabIndex={0} aria-label="Drogas que faltan cargar">
            {faltanCargar.map((d) => (
              <span
                key={d.id}
                className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-white px-2 py-0.5 text-xs text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
              >
                <span>{d.nombre}</span>
                <span className="text-[10px] text-zinc-400 font-mono">({d.unidad_base_simbolo})</span>
              </span>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
