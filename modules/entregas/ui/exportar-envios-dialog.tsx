"use client";

/**
 * "Exportar envíos" dialog (openspec/specs/envios-repartidores/spec.md E11): URL carries only `repartidorId` and optional
 * `fecha` (no patient data); opens the PDF directly from the click handler to avoid popup blockers.
 */
import { useId, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { Printer } from "lucide-react";
import { Combobox, type ComboboxOption } from "@/shared/ui/combobox";
import { DateInput } from "@/shared/ui/date-input";
import { buscarRepartidoresParaCombobox } from "@/modules/repartidores/ui/repartidor-search";

const CLASE_DIALOG =
  "card fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-x-hidden overflow-y-auto p-0 text-left text-foreground shadow-lg backdrop:bg-black/40 dark:border-zinc-800 dark:bg-zinc-900";

/** E3: includes inactive repartidores because they may still carry pending envíos. */
const buscarRepartidores = buscarRepartidoresParaCombobox(false);

export function hrefEnviosPdf(repartidorId: string, fecha: string): string {
  const params = new URLSearchParams({ repartidorId });
  if (fecha) params.set("fecha", fecha);
  return `/api/entregas/envios/pdf?${params.toString()}`;
}

export interface ExportarEnviosDialogProps {
  fechaHoy: string;
}

export function ExportarEnviosDialog({ fechaHoy }: ExportarEnviosDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const presionoFondoRef = useRef(false);
  const tituloId = useId();
  const fechaId = useId();
  const [repartidor, setRepartidor] = useState<ComboboxOption | null>(null);
  const [fecha, setFecha] = useState(fechaHoy);

  function cerrar() {
    dialogRef.current?.close();
  }

  function exportar() {
    if (!repartidor) return;
    window.open(hrefEnviosPdf(repartidor.value, fecha), "_blank", "noreferrer");
    cerrar();
  }

  // Close only when both pointerdown and click land on the dialog backdrop (prevents closing on drag-out).
  function alPresionar(event: PointerEvent<HTMLDialogElement>) {
    presionoFondoRef.current = event.target === event.currentTarget;
  }
  function alHacerClick(event: MouseEvent<HTMLDialogElement>) {
    const cerrarPorFondo = presionoFondoRef.current && event.target === event.currentTarget;
    presionoFondoRef.current = false;
    if (cerrarPorFondo) cerrar();
  }

  return (
    <>
      <button type="button" onClick={() => dialogRef.current?.showModal()} aria-haspopup="dialog" className="btn btn-secondary">
        <Printer className="size-4" aria-hidden />
        Exportar envíos
      </button>
      <dialog ref={dialogRef} aria-labelledby={tituloId} onPointerDown={alPresionar} onClick={alHacerClick} className={CLASE_DIALOG}>
        <div tabIndex={-1} autoFocus className="p-4 outline-none sm:p-5">
          <h2 id={tituloId} className="text-lg font-semibold">
            Exportar envíos
          </h2>
          <p className="mb-4 text-sm text-zinc-500">Hoja con los envíos pendientes de firma que lleva un repartidor, lista para imprimir.</p>

          <div className="flex flex-col gap-4">
            <Combobox
              label="Repartidor"
              placeholder="Buscar repartidor por nombre o teléfono"
              search={buscarRepartidores}
              value={repartidor}
              onChange={setRepartidor}
              floating
              helperText="Los repartidores inactivos aparecen marcados: pueden tener envíos pendientes."
            />

            <div className="field">
              <label htmlFor={fechaId} className="field-label">
                Fecha de envío
              </label>
              <DateInput id={fechaId} value={fecha} onValueChange={setFecha} />
              <p className="field-help">
                {fecha ? (
                  <>
                    Solo los envíos de ese día.{" "}
                    <button type="button" onClick={() => setFecha("")} className="font-medium text-primary underline">
                      Ver todos los pendientes
                    </button>
                  </>
                ) : (
                  "Se incluyen todos los envíos pendientes del repartidor."
                )}
              </p>
            </div>
          </div>

          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={cerrar} className="btn btn-secondary btn-sm">
              Cancelar
            </button>
            <button type="button" onClick={exportar} disabled={!repartidor} className="btn btn-primary btn-sm">
              <Printer className="size-3.5" aria-hidden />
              Exportar
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
