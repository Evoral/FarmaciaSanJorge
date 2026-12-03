"use client";

/**
 * `/admin/configuracion/pin` (openspec/specs/cuentas-de-sector/spec.md): per-farmacia verification methods.
 * Always-on methods (PIN) render checked and disabled; configurable methods use controlled `Set` state so
 * failed submits never lose toggles.
 */
import { useState } from "react";
import { ReauthAwareForm } from "@/modules/auth/ui/reauth-aware-form";
import type { MetodoVerificacionConfig } from "../domain/metodos-verificacion";
import { configurarMetodosVerificacionAction } from "./actions";

export interface MetodosVerificacionFormProps {
  metodos: readonly MetodoVerificacionConfig[];
  /** Read-only rendering (no `config.editar`). */
  disabled?: boolean;
}

export function MetodosVerificacionForm({ metodos, disabled = false }: MetodosVerificacionFormProps) {
  const [activos, setActivos] = useState<Set<string>>(
    () => new Set(metodos.filter((metodo) => !metodo.siempreHabilitado && metodo.habilitado).map((metodo) => metodo.metodo)),
  );

  function cambiar(metodo: string, activo: boolean) {
    setActivos((previo) => {
      const siguiente = new Set(previo);
      if (activo) siguiente.add(metodo);
      else siguiente.delete(metodo);
      return siguiente;
    });
  }

  const campos = (
    <ul className="group-card flex flex-col divide-y divide-zinc-100">
      {metodos.map((metodo) => (
        <li key={metodo.metodo} className="px-3 py-1">
          <label className="toggle-switch w-full justify-between text-[0.8125rem] text-zinc-900">
            <span className="flex min-w-0 items-center gap-2">
              <span>{metodo.etiqueta}</span>
              {metodo.siempreHabilitado ? <span className="badge">Siempre habilitado</span> : null}
            </span>
            {metodo.siempreHabilitado ? (
              <input type="checkbox" role="switch" checked disabled aria-label={`${metodo.etiqueta} (siempre habilitado)`} />
            ) : (
              <input
                type="checkbox"
                role="switch"
                name="metodos"
                value={metodo.metodo}
                checked={activos.has(metodo.metodo)}
                disabled={disabled}
                onChange={(event) => cambiar(metodo.metodo, event.target.checked)}
                aria-label={metodo.etiqueta}
              />
            )}
          </label>
        </li>
      ))}
    </ul>
  );

  if (disabled) return campos;

  return (
    <ReauthAwareForm action={configurarMetodosVerificacionAction} submitLabel="Guardar cambios" pendingLabel="Guardando…">
      {campos}
    </ReauthAwareForm>
  );
}
