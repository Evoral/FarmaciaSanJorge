"use client";

import { useState, useTransition, type Dispatch, type RefObject, type SetStateAction } from "react";
import { X, Loader2 } from "lucide-react";
import { ToneBadge } from "@/shared/ui/status-badge";
import { useOperador } from "@/shared/ui/operador";
import { CAMPOS_DE_OPERADOR } from "@/shared/auth/operador-campos";
import { formatVencimientoLote } from "@/shared/format/fecha";
import {
  pasarAStockAction,
  type PasarAStockState,
} from "../actions";
import type { GrupoPreviewStock } from "../../domain/existencia-inicial";
import type { FilaPlanillaConEstado } from "../../application/get-planilla-relevamiento";
import { DIALOG_CLASS } from "./planilla.utils";

export interface PasarAStockDialogProps {
  dialogRef: RefObject<HTMLDialogElement | null>;
  apertura: number;
  setApertura: Dispatch<SetStateAction<number>>;
  filasValidas: FilaPlanillaConEstado[];
  gruposPreview: GrupoPreviewStock<FilaPlanillaConEstado>[];
  saveQueuesRef: RefObject<Map<string, Promise<unknown>>>;
}

export function PasarAStockDialog({
  dialogRef,
  apertura,
  setApertura,
  filasValidas,
  gruposPreview,
  saveQueuesRef,
}: PasarAStockDialogProps) {
  const [resultadoPasar, setResultadoPasar] = useState<PasarAStockState | null>(null);
  const [isPendingPasar, startTransitionPasar] = useTransition();
  const operador = useOperador();

  function handleConfirmarPasarAStock() {
    startTransitionPasar(async () => {
      await Promise.allSettled([...saveQueuesRef.current.values()]);
      const datos = new FormData();
      let pedirOperador = operador.requierePin("stock.partida.ingresar");
      let errorOperador: string | undefined;
      let resultado: PasarAStockState;

      for (;;) {
        if (pedirOperador) {
          const campos = await operador.pedir(errorOperador);
          if (!campos) return;
          for (const [campo, valor] of Object.entries(campos)) datos.set(campo, valor);
        }
        resultado = await pasarAStockAction({ status: "idle" }, datos);
        if (resultado.status === "operador-required") {
          pedirOperador = true;
          errorOperador = undefined;
        } else if (
          resultado.status === "error" &&
          "fields" in resultado &&
          (resultado as { fields?: string[] }).fields?.some((field) => CAMPOS_DE_OPERADOR.includes(field))
        ) {
          pedirOperador = true;
          errorOperador = resultado.message;
        } else {
          break;
        }
      }
      setResultadoPasar(resultado);
    });
  }

  return (
    <dialog
      ref={dialogRef}
      className={DIALOG_CLASS}
      onClose={() => {
        setApertura((n) => n + 1);
        setResultadoPasar(null);
      }}
    >
      <div key={apertura} className="flex flex-col gap-4 p-5">
        <div className="flex items-start justify-between gap-3 border-b border-zinc-200 pb-3 dark:border-zinc-800">
          <div>
            <h3 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
              {resultadoPasar ? "Resultado de pasar a stock" : "Pasar filas a stock"}
            </h3>
            <p className="text-xs text-zinc-500">
              {resultadoPasar
                ? resultadoPasar.status === "success"
                  ? resultadoPasar.message
                  : "Ocurrió un error al procesar el pase a stock."
                : `${filasValidas.length} fila${filasValidas.length === 1 ? "" : "s"} lista${filasValidas.length === 1 ? "" : "s"} se agruparán en ${gruposPreview.length} partida${gruposPreview.length === 1 ? "" : "s"}.`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Cerrar diálogo"
            className="btn btn-ghost btn-sm"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        {resultadoPasar ? (
          <div className="flex flex-col gap-4">
            {resultadoPasar.status === "success" ? (
              <div className="flex flex-col gap-2 max-h-96 overflow-y-auto">
                {resultadoPasar.resultados.map((r, i) => (
                  <div
                    key={r.grupoClave || i}
                    className="flex items-center justify-between rounded-md border border-zinc-200 bg-zinc-50 p-3 text-sm dark:border-zinc-800 dark:bg-zinc-800/40"
                  >
                    <div className="flex flex-col">
                      <span className="font-medium text-zinc-900 dark:text-zinc-100">
                        {r.drogaNombre} · Lote {r.lote}
                      </span>
                      {r.ok ? (
                        <span className="text-xs text-emerald-600 dark:text-emerald-400">
                          Partida creada / actualizada
                        </span>
                      ) : (
                        <span className="text-xs text-red-600 dark:text-red-400">
                          {r.error}
                        </span>
                      )}
                    </div>
                    {r.ok ? (
                      <ToneBadge tone="success">Pasada</ToneBadge>
                    ) : (
                      <ToneBadge tone="danger">Error</ToneBadge>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-md border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
                <p className="font-medium">{(resultadoPasar as { message?: string }).message ?? "Error"}</p>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => dialogRef.current?.close()}
                className="btn btn-secondary btn-sm"
              >
                Cerrar
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2 max-h-96 overflow-y-auto">
              {gruposPreview.map((g) => (
                <div
                  key={g.clave}
                  className="flex flex-col gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 p-3 text-sm dark:border-zinc-800 dark:bg-zinc-800/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                      {g.drogaNombre}
                    </span>
                    <span className="text-xs text-zinc-500 font-mono">
                      Lote: {g.lote}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
                    <span>Total: {g.cantidadTotalBase} {g.unidadBaseSimbolo}</span>
                    <span>·</span>
                    <span>{g.proveedorRazonSocial ?? "Sin proveedor"}</span>
                    {g.fechaVencimiento ? (
                      <>
                        <span>·</span>
                        <span>Vto: {formatVencimientoLote(g.fechaVencimiento)}</span>
                      </>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {g.sinCosto ? (
                      <span className="inline-flex items-center text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                        Sin costo (tomará costo vigente de proveedor o $0)
                      </span>
                    ) : null}
                    {g.esVencida ? (
                      <span className="inline-flex items-center text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800">
                        Vencida (quedará vencida con saldo)
                      </span>
                    ) : null}
                    {g.filas.length > 1 ? (
                      <span className="inline-flex items-center text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded px-1.5 py-0.5 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800">
                        Suma {g.filas.length} filas
                      </span>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => dialogRef.current?.close()}
                className="btn btn-ghost btn-sm"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmarPasarAStock}
                disabled={isPendingPasar || gruposPreview.length === 0}
                className="btn btn-primary btn-sm"
              >
                {isPendingPasar ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                    <span>Pasando a stock...</span>
                  </>
                ) : (
                  <span>Confirmar y pasar a stock</span>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
