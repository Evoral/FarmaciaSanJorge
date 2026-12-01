"use client";

/** Stock reservation/recalculation dialog (openspec/specs/reserva-stock-preparacion/spec.md). No backdrop close so entered data is not lost. */
import { useId, useRef, useState } from "react";
import { CircleAlert, FlaskConical, PencilLine, X } from "lucide-react";
import { toast } from "@/shared/ui/toast";
import { ConfirmarPreparacionForm } from "./confirmar-form/confirmar-form";
import { getConfirmacionDeFichaAction, getRecalculoDeReservaAction } from "./actions";
import type { ConfirmacionDeFichaState } from "./action-state";

export interface ContinuarPreparacionDialogProps {
  objetivo: { fichaTecnicaId: string } | { reservaDePreparacionId: string };
  itemNombre: string;
}

export function ContinuarPreparacionDialog({ objetivo, itemNombre }: ContinuarPreparacionDialogProps) {
  const modificar = "reservaDePreparacionId" in objetivo;
  const dialogRef = useRef<HTMLDialogElement>(null);
  // Bumped on every opening and closing: a late answer from a previous opening is ignored.
  const aperturaRef = useRef(0);
  const tituloId = useId();
  const [contenido, setContenido] = useState<ConfirmacionDeFichaState | null>(null);

  async function leer() {
    const apertura = aperturaRef.current;
    const resultado =
      "reservaDePreparacionId" in objetivo
        ? await getRecalculoDeReservaAction(objetivo.reservaDePreparacionId)
        : await getConfirmacionDeFichaAction(objetivo.fichaTecnicaId);
    if (aperturaRef.current === apertura) setContenido(resultado);
  }

  async function abrir() {
    aperturaRef.current++;
    setContenido(null);
    dialogRef.current?.showModal();
    await leer();
  }

  function cerrar() {
    dialogRef.current?.close();
  }

  const cancelar = (
    <button type="button" onClick={cerrar} className="btn btn-secondary">
      Cancelar
    </button>
  );

  return (
    <>
      {modificar ? (
        <button type="button" onClick={abrir} aria-haspopup="dialog" className="btn btn-secondary btn-sm">
          <PencilLine className="size-3.5" aria-hidden />
          Recalcular reserva
        </button>
      ) : (
        <button type="button" onClick={abrir} aria-haspopup="dialog" className="btn btn-primary">
          <FlaskConical className="size-4" aria-hidden />
          Marcar como preparada
        </button>
      )}
      <dialog
        ref={dialogRef}
        aria-labelledby={tituloId}
        // Escape or `close()`: the next opening starts over with fresh data.
        onClose={() => {
          aperturaRef.current++;
          setContenido(null);
        }}
        className="card m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-4xl p-0 text-left text-foreground shadow-lg backdrop:bg-black/40 dark:border-zinc-800 dark:bg-zinc-900"
      >
        <div className="flex flex-col gap-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id={tituloId} className="text-lg font-semibold">
                {modificar ? "Recalcular reserva" : "Marcar como preparada"}
              </h2>
              <p className="truncate text-sm text-zinc-500">{itemNombre}</p>
            </div>
            <button type="button" onClick={cerrar} aria-label="Cerrar" className="btn btn-ghost btn-sm">
              <X className="size-4" aria-hidden />
            </button>
          </div>

          {contenido === null ? (
            <p role="status" className="text-sm text-zinc-500">
              Cargando…
            </p>
          ) : contenido.status === "error" ? (
            <>
              <div role="alert" className="alert alert-danger">
                <CircleAlert aria-hidden />
                <p>{contenido.message}</p>
              </div>
              <div className="flex justify-end">{cancelar}</div>
            </>
          ) : (
            <>
              <p className="text-sm text-zinc-600">Revisá de qué partidas se toma cada línea ({contenido.datos.lineas.length}) y reservá el stock.</p>
              <ConfirmarPreparacionForm
                datos={contenido.datos}
                destino={objetivo}
                extraActions={cancelar}
                // A dilución elaborated from the form: read the lots again, the form keeps what was typed.
                onRecargarDatos={() => void leer()}
                onSuccess={(message) => {
                  if (message) toast(message);
                  cerrar();
                }}
              />
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
