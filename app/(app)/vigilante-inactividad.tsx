"use client";

/**
 * Idle watcher for authenticated routes: pings the server while the user is active so long form edits do not expire
 * mid-typing, and shares activity across tabs via `localStorage` so an idle tab never logs out an active one.
 */
import { useEffect } from "react";
import { cerrarSesionPorInactividadAction, verificarSesionAction } from "./sesion-actions";

const PING_MS = 2 * 60_000;
const CHEQUEO_MS = 30_000;
/** Server `ultimo_uso_en` can trail by one ping + 1 min touch granularity + one check: close before the server does. */
const MARGEN_MS = PING_MS + 60_000 + CHEQUEO_MS;
const CLAVE_ACTIVIDAD = "fsj:ultima-actividad";
const EVENTOS_ACTIVIDAD = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;

function leerActividadCompartida(): number {
  try {
    return Number(window.localStorage.getItem(CLAVE_ACTIVIDAD)) || 0;
  } catch {
    return 0;
  }
}

function escribirActividadCompartida(valor: number) {
  try {
    window.localStorage.setItem(CLAVE_ACTIVIDAD, String(valor));
  } catch {
    // Private mode / blocked storage: this tab still tracks its own activity.
  }
}

function irAlLogin() {
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/login");
}

export function VigilanteInactividad({ idleMinutes }: { idleMinutes: number }) {
  useEffect(() => {
    const limiteMs = idleMinutes * 60_000 - MARGEN_MS;
    let ultimaActividad = Date.now();
    let ultimoPing = Date.now();
    let ultimaEscritura = 0;
    let saliendo = false;

    escribirActividadCompartida(ultimaActividad);

    async function verificar() {
      ultimoPing = Date.now();
      try {
        if (!(await verificarSesionAction())) salir(false);
      } catch {
        // Network hiccup: the next ping or check retries.
      }
    }

    function salir(cerrar: boolean) {
      if (saliendo) return;
      saliendo = true;
      void (cerrar ? cerrarSesionPorInactividadAction() : Promise.resolve()).catch(() => {}).finally(irAlLogin);
    }

    function alActuar() {
      if (saliendo) return;
      const ahora = Date.now();
      ultimaActividad = ahora;
      if (ahora - ultimaEscritura > 5_000) {
        ultimaEscritura = ahora;
        escribirActividadCompartida(ahora);
      }
      if (ahora - ultimoPing > PING_MS) void verificar();
    }

    function chequear() {
      if (saliendo) return;
      const actividad = Math.max(ultimaActividad, leerActividadCompartida());
      if (Date.now() - actividad >= limiteMs) salir(true);
    }

    function alVolverVisible() {
      if (document.visibilityState !== "visible") return;
      // After a laptop sleep or a long time in another tab: the timer may not have run.
      chequear();
      if (!saliendo) void verificar();
    }

    for (const evento of EVENTOS_ACTIVIDAD) window.addEventListener(evento, alActuar, { passive: true, capture: true });
    document.addEventListener("visibilitychange", alVolverVisible);
    const intervalo = window.setInterval(chequear, CHEQUEO_MS);
    return () => {
      for (const evento of EVENTOS_ACTIVIDAD) window.removeEventListener(evento, alActuar, { capture: true });
      document.removeEventListener("visibilitychange", alVolverVisible);
      window.clearInterval(intervalo);
    };
  }, [idleMinutes]);

  return null;
}
