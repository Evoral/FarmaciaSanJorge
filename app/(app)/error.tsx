"use client";

import { useEffect } from "react";
import { verificarSesionAction } from "./sesion-actions";

/**
 * Error boundary for authenticated routes: shows fixed Spanish copy (never raw errors; `digest` correlates with
 * server logs). On client navigation an expired session throws in the page's `requireSession()` because the shared
 * layout does not re-render, so we check the server and redirect to `/login` when gone.
 */

/** Hard load so `app/(app)/layout.tsx` re-runs; `router.push` would hit the same server-component error. */
function irAlInicio() {
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/");
}

export default function AppError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    verificarSesionAction()
      .then((vigente) => {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        if (!vigente) window.location.assign("/login");
      })
      .catch(() => {});
  }, [error]);

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 py-12">
      <h1 className="text-2xl font-semibold">Algo salió mal</h1>
      <p className="text-zinc-600">
        No se pudo mostrar esta página. Volvé a intentarlo; si el problema persiste, contactá al administrador.
      </p>
      {error.digest ? <p className="text-xs text-zinc-500">Referencia para soporte: {error.digest}</p> : null}
      <div className="flex gap-3">
        <button type="button" className="btn btn-primary" onClick={() => retry()}>
          Reintentar
        </button>
        <button type="button" className="btn btn-secondary" onClick={irAlInicio}>
          Ir al inicio
        </button>
      </div>
    </main>
  );
}
