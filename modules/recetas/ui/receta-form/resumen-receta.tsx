"use client";

import Link from "next/link";
import { AlertCircle, RotateCcw, TriangleAlert } from "lucide-react";
import { PresupuestoPanel } from "../presupuesto-panel";
import { ORIGEN_RECETA_LABELS } from "../../domain/receta";
import type { OrigenReceta } from "../../domain/receta";
import { SubmitButton } from "./campos";
import { fechaVisible } from "./receta-form-estado";
import type { ItemRecetaBorrador } from "./receta-form-estado";

export interface ResumenRecetaProps {
  mode: "crear" | "editar" | "importar";
  encabezadoOculto: boolean;
  personaIdBase: string;
  disabled: boolean;
  isPending: boolean;
  itemsCount: number;
  totalComponentes: number;
  itemsSinGuardar: boolean;
  encabezadoSinGuardar: boolean;
  errorVisible: string | null;
  onRestablecer: () => void;
  mostrarPrecio: boolean;
  puedePresupuestar: boolean;
  puedeVerCosto: boolean;
  itemsEnvio: ItemRecetaBorrador[];
  pagoPanel: {
    pagada: boolean;
    onChange: (pagada: boolean) => void;
    disabled: boolean;
    name: string | undefined;
  };
  pacienteResumen: string;
  medicoResumen: string;
  fechaPrescripcion: string;
  origen: OrigenReceta;
  cancelarHref: string | null;
}

export function ResumenReceta({
  mode,
  encabezadoOculto,
  personaIdBase,
  disabled,
  isPending,
  itemsCount,
  totalComponentes,
  itemsSinGuardar,
  encabezadoSinGuardar,
  errorVisible,
  onRestablecer,
  mostrarPrecio,
  puedePresupuestar,
  puedeVerCosto,
  itemsEnvio,
  pagoPanel,
  pacienteResumen,
  medicoResumen,
  fechaPrescripcion,
  origen,
  cancelarHref,
}: ResumenRecetaProps) {
  if (encabezadoOculto) {
    if (!itemsSinGuardar && !errorVisible) return null;
    return (
      <section aria-labelledby={`${personaIdBase}-resumen`} className="panel bg-zinc-50">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="text-sm">
              <h2 id={`${personaIdBase}-resumen`} className="inline font-semibold text-zinc-900">
                Resumen
              </h2>
              <span className="text-zinc-500 tabular-nums">
                {" "}
                · {itemsCount} {itemsCount === 1 ? "ítem" : "ítems"} ({totalComponentes} {totalComponentes === 1 ? "componente" : "componentes"})
              </span>
            </div>
            {itemsSinGuardar ? (
              <p className="flex items-start gap-1.5 text-xs text-zinc-500">
                <TriangleAlert className="mt-px size-3.5 flex-none text-amber-600" aria-hidden />
                <span>
                  <strong className="font-medium text-amber-700">Cambios no guardados.</strong> Al guardar, la ficha técnica de cada ítem se recalcula automáticamente.
                </span>
              </p>
            ) : null}
          </div>
          <div className="flex flex-none items-center gap-2">
            {itemsSinGuardar ? (
              <button type="button" onClick={onRestablecer} disabled={isPending} className="btn btn-secondary">
                <RotateCcw className="size-4" aria-hidden />
                Deshacer cambios
              </button>
            ) : null}
            <SubmitButton label="Guardar cambios" pending={isPending} sinGuardar={itemsSinGuardar} sinCambios={!itemsSinGuardar} compacto />
          </div>
        </div>
        {errorVisible ? (
          <div className="px-5 pb-3">
            <div role="alert" className="alert alert-danger">
              <AlertCircle aria-hidden />
              <p>{errorVisible}</p>
            </div>
          </div>
        ) : null}
      </section>
    );
  }

  return (
    <aside className="split-aside flex flex-col gap-4" aria-label="Resumen y guardado">
      {mostrarPrecio ? (
        <PresupuestoPanel
          items={itemsEnvio}
          pago={pagoPanel}
          cotizacion={puedePresupuestar ? { paciente: pacienteResumen, medico: medicoResumen } : undefined}
          puedeVerPrecio={puedePresupuestar}
          puedeVerCosto={puedeVerCosto}
        />
      ) : null}

      <div className="panel">
        <div className="panel-header">
          <h2>Resumen</h2>
        </div>
        <div className="panel-body flex flex-col gap-4">
          <dl className="summary-dl">
            <>
              <dt>Paciente</dt>
              <dd data-empty={!pacienteResumen || undefined} title={pacienteResumen || undefined}>
                {pacienteResumen || "Sin elegir"}
              </dd>
              <dt>Médico</dt>
              <dd data-empty={!medicoResumen || undefined} title={medicoResumen || undefined}>
                {medicoResumen || "Sin elegir"}
              </dd>
              <dt>Prescripción</dt>
              <dd data-empty={!fechaPrescripcion || undefined} className="tabular-nums">
                {fechaVisible(fechaPrescripcion) || "Sin fecha"}
              </dd>
              <dt>Origen</dt>
              <dd>{ORIGEN_RECETA_LABELS[origen]}</dd>
            </>
            <dt>Ítems</dt>
            <dd className="tabular-nums">
              {itemsCount} ({totalComponentes} {totalComponentes === 1 ? "componente" : "componentes"})
            </dd>
          </dl>

          {!mostrarPrecio ? (
            <label className="toggle-switch font-medium text-zinc-900">
              <input type="checkbox" role="switch" name={pagoPanel.name} checked={pagoPanel.pagada} disabled={disabled} onChange={(e) => pagoPanel.onChange(e.target.checked)} />
              {pagoPanel.pagada ? "Pagada" : "Marcar como pagada"}
            </label>
          ) : null}

          {errorVisible ? (
            <div role="alert" className="alert alert-danger">
              <AlertCircle aria-hidden />
              <p>{errorVisible}</p>
            </div>
          ) : null}

          <div className="flex flex-col gap-2">
            <SubmitButton label={mode === "crear" ? "Crear receta" : mode === "editar" ? "Guardar cambios" : "Registrar receta"} pending={isPending} sinGuardar={itemsSinGuardar || encabezadoSinGuardar} />
            {itemsSinGuardar || encabezadoSinGuardar ? (
              <button type="button" onClick={onRestablecer} disabled={isPending} className="btn btn-secondary w-full">
                <RotateCcw className="size-4" aria-hidden />
                Deshacer cambios
              </button>
            ) : null}
            {cancelarHref ? (
              <Link href={cancelarHref} className="btn btn-ghost w-full">
                Cancelar
              </Link>
            ) : null}
          </div>
        </div>
      </div>
    </aside>
  );
}
