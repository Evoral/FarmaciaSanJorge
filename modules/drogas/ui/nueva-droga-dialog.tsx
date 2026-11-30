"use client";

/**
 * Dialog wrapper around `DrogaForm` for creating a droga from other screens without leaving them. Unmounts its
 * content when closed so each opening resets to `nombreInicial`; must render outside any `<form>` to avoid nested-form
 * submit bubbling.
 */
import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";
import { DrogaForm, type UnidadOpcion } from "./droga-form";
import type { DrogaCreada } from "./action-state";

export interface NuevaDrogaDialogProps {
  abierta: boolean;
  nombreInicial: string;
  unidades: UnidadOpcion[];
  subtitulo?: string;
  contralorActivo?: boolean;
  onCreada: (droga: DrogaCreada) => void;
  onCerrar: () => void;
}

export function NuevaDrogaDialog({ abierta, nombreInicial, unidades, subtitulo, contralorActivo, onCreada, onCerrar }: NuevaDrogaDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const presionoFondoRef = useRef(false);
  const tituloId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (abierta && !dialog.open) dialog.showModal();
    if (!abierta && dialog.open) dialog.close();
  }, [abierta]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={tituloId}
      // Native Escape and backdrop close both route through onClose to sync caller state.
      onClose={onCerrar}
      onPointerDown={(event) => {
        presionoFondoRef.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        const cerrarPorFondo = presionoFondoRef.current && event.target === event.currentTarget;
        presionoFondoRef.current = false;
        if (cerrarPorFondo) dialogRef.current?.close();
      }}
      className="card m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-3xl p-0 text-left text-foreground shadow-lg backdrop:bg-black/40 dark:border-zinc-800 dark:bg-zinc-900"
    >
      {abierta ? (
        <div className="p-5">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h2 id={tituloId} className="text-lg font-semibold">
                Nuevo insumo
              </h2>
              {subtitulo ? <p className="text-[0.8125rem] text-zinc-600 dark:text-zinc-400">{subtitulo}</p> : null}
            </div>
            <button type="button" onClick={() => dialogRef.current?.close()} className="btn btn-ghost btn-sm btn-icon" aria-label="Cerrar el alta de insumo">
              <X className="size-4" aria-hidden />
            </button>
          </div>
          <DrogaForm mode="crear" unidades={unidades} disabled={false} nombreInicial={nombreInicial} onCreada={onCreada} contralorActivo={contralorActivo} />
        </div>
      ) : null}
    </dialog>
  );
}
