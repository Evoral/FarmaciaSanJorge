"use client";

import type { ReactNode } from "react";
import { Save, TriangleAlert } from "lucide-react";
import type { UnidadOpcion } from "../../infrastructure/formulario-queries";

export function SubmitButton({ label, pending, sinGuardar = false, compacto = false, sinCambios = false }: { label: string; pending: boolean; sinGuardar?: boolean; compacto?: boolean; sinCambios?: boolean }) {
  return (
    <button type="submit" disabled={pending || sinCambios} title={sinCambios ? "No hay cambios para guardar." : undefined} className={compacto ? "btn btn-primary" : "btn btn-primary w-full"}>
      {pending ? <span className="spinner border-white/40 border-t-white" aria-hidden /> : <Save className="size-4" aria-hidden />}
      {pending ? "Guardando…" : label}
      {!pending && sinGuardar ? (
        <>
          <TriangleAlert className="size-4 text-amber-300" aria-hidden />
          <span className="sr-only">(cambios sin guardar)</span>
        </>
      ) : null}
    </button>
  );
}

export function FormSection({ title, description, children, id }: { title: string; description?: string; children: ReactNode; id: string }) {
  return (
    <section aria-labelledby={id} className="panel">
      <div className="panel-header">
        <h2 id={id}>{title}</h2>
        {description ? <p>{description}</p> : null}
      </div>
      <div className="panel-body">{children}</div>
    </section>
  );
}

export function OpcionesUnidad({ unidades }: { unidades: UnidadOpcion[] }) {
  return unidades.map((u) => (
    <option key={u.id} value={u.id}>
      {u.nombre} ({u.simbolo})
    </option>
  ));
}
