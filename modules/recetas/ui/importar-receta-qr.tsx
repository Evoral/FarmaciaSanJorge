"use client";

/**
 * QR/link import panel (openspec/specs/importacion-receta-qr/spec.md): submits via POST only (never in URL).
 * Persistent `role="status"` announces readings; `role="alert"` unmounts while pending so repeated errors re-announce.
 * Per-equipo mode overrides farmacia setting in browser storage and only toggles camera UI visibility.
 */
import { useActionState, useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { AlertCircle, Camera, QrCode, X } from "lucide-react";
import { leerRecetaQrAction } from "./actions";
import { IDLE_LEER_RECETA_STATE } from "./action-state";
import { MENSAJE_ANUNCIO_LEYENDO, textoAnuncioLectura } from "./anuncio-lectura";
import { MENSAJE_CAMARA_CERRADA, MENSAJE_CAMARA_LECTURA_EN_CURSO, enviarFormulario, mensajeEstadoCamara, soporteCamara } from "./camara-qr";
import { EscanerQrCamara, leerEntornoCamara } from "./escaner-qr-camara";
import { debeRecuperarFoco } from "./foco-lectura";
import { almacenDelNavegador, guardarPreferenciaLectorQr, leerPreferenciaLectorQr } from "./preferencia-lector-qr";
import type { VistaPreviaImportacion } from "../domain/importacion-receta";
import {
  ELECCION_EQUIPO_SEGUN_FARMACIA,
  ETIQUETA_MODO_LECTOR_QR,
  MODOS_LECTOR_QR,
  resolverModoLectorQr,
  type EleccionEquipoLectorQr,
  type ModoLectorQr,
} from "../domain/modo-lector-qr";
import { useFormSubmit } from "@/shared/ui/use-form-submit";

export interface ImportarRecetaQrProps {
  onLeida: (vistaPrevia: VistaPreviaImportacion) => void;
  onDescartar: () => void;
  importando: boolean;
  autoEnfocar?: boolean;
  modoLectorFarmacia: ModoLectorQr;
  tenantId: string;
}

const noSuscribirse = () => () => {};

const suscribirseAlAlmacen = (avisar: () => void) => {
  window.addEventListener("storage", avisar);
  return () => window.removeEventListener("storage", avisar);
};

const TEXTO_POR_MODO: Record<ModoLectorQr, { ayuda: string; placeholder: string }> = {
  CAMARA: { ayuda: "Usá el lector, pegá el link o escaneá con la cámara.", placeholder: "Escaneá el QR o pegá el link" },
  LECTOR: { ayuda: "Escaneá el QR con el lector o pegá el link.", placeholder: "Escaneá el QR con el lector o pegá el link" },
};

export function ImportarRecetaQr({ onLeida, onDescartar, importando, autoEnfocar = true, modoLectorFarmacia, tenantId }: ImportarRecetaQrProps) {
  const [state, formAction, isPending] = useActionState(leerRecetaQrAction, IDLE_LEER_RECETA_STATE);
  const { onSubmit } = useFormSubmit(formAction);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const botonCamaraRef = useRef<HTMLButtonElement>(null);
  const [camaraAbierta, setCamaraAbierta] = useState(false);
  const [anuncioCamara, setAnuncioCamara] = useState("");
  // null on server/hydration so camera button appears only after mount.
  const soporte = useSyncExternalStore(
    noSuscribirse,
    () => soporteCamara(leerEntornoCamara(false)),
    () => null,
  );
  // null on server/hydration so farmacia mode renders until browser storage is read.
  const eleccionGuardada = useSyncExternalStore(
    suscribirseAlAlmacen,
    () => leerPreferenciaLectorQr(almacenDelNavegador(), tenantId),
    () => null,
  );
  const [eleccionEnPagina, setEleccionEnPagina] = useState<EleccionEquipoLectorQr | null>(null);
  const eleccionEquipo = eleccionEnPagina ?? eleccionGuardada ?? ELECCION_EQUIPO_SEGUN_FARMACIA;
  const modo = resolverModoLectorQr({ farmacia: modoLectorFarmacia, equipo: eleccionEquipo });
  /** Closes the gap before `isPending` turns true on rapid Enter presses. */
  const enVuelo = useRef(false);
  const origenLectura = useRef<"camara" | "teclado">("teclado");
  const origenSiguiente = useRef<"camara" | "teclado">("teclado");
  const inputId = useId();
  const errorId = useId();
  const avisoCamaraId = useId();
  const selectorEquipoId = useId();

  const enfocarYSeleccionar = () => {
    inputRef.current?.focus();
    inputRef.current?.select();
  };

  useEffect(() => {
    if (state.status === "idle") return;
    enVuelo.current = false;
    // Never steal focus if user moved to manual form before a late error arrived.
    if (debeRecuperarFoco({ status: state.status, activo: document.activeElement, cuerpo: document.body, panel: panelRef.current, origen: origenLectura.current })) enfocarYSeleccionar();
    if (state.status === "success") onLeida(state.vistaPrevia);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // Guard against scanners that send Enter twice before `isPending` updates.
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (isPending || enVuelo.current) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    enVuelo.current = true;
    origenLectura.current = origenSiguiente.current;
    setAnuncioCamara("");
    setCamaraAbierta(false);
    onSubmit(event);
  };

  const abrirCamara = () => setCamaraAbierta(true);

  const alLeerConCamara = (texto: string) => {
    setCamaraAbierta(false);
    // Do not interrupt an in-flight reading; announce so the user scans again.
    if (isPending || enVuelo.current) {
      setAnuncioCamara(MENSAJE_CAMARA_LECTURA_EN_CURSO);
      return;
    }
    if (inputRef.current) inputRef.current.value = texto;
    if (!formRef.current) return;
    origenSiguiente.current = "camara";
    try {
      enviarFormulario(formRef.current);
    } finally {
      origenSiguiente.current = "teclado";
    }
  };

  // `mensaje` is set on auto-close (e.g. tab hidden); only restore focus on manual close.
  const alCerrarCamara = (mensaje?: string) => {
    setCamaraAbierta(false);
    setAnuncioCamara(mensaje ?? MENSAJE_CAMARA_CERRADA);
    if (mensaje === undefined) botonCamaraRef.current?.focus();
  };

  // Auto-submit pasted links (no separate "Leer" button).
  const pegado = useRef(false);
  const alCambiarTexto = () => {
    if (!pegado.current) return;
    pegado.current = false;
    if (inputRef.current?.value.trim() && formRef.current) enviarFormulario(formRef.current);
  };

  const handleDescartar = () => {
    onDescartar();
    enfocarYSeleccionar();
  };

  const alElegirEnEquipo = (eleccion: EleccionEquipoLectorQr) => {
    guardarPreferenciaLectorQr(almacenDelNavegador(), tenantId, eleccion);
    setEleccionEnPagina(eleccion);
    // Unmounting scanner stops all camera tracks when switching to LECTOR.
    if (camaraAbierta && resolverModoLectorQr({ farmacia: modoLectorFarmacia, equipo: eleccion }) === "LECTOR") {
      setCamaraAbierta(false);
      setAnuncioCamara(MENSAJE_CAMARA_CERRADA);
    }
  };

  const mostrarError = state.status === "error" && !isPending;
  // Only mark input invalid for errors on the code itself, not network/permission errors.
  const entradaInvalida = mostrarError && state.campo === "codigo";
  const anuncio = textoAnuncioLectura({ isPending, status: state.status, importando }) || anuncioCamara;
  const camaraDisponible = soporte !== null && soporte !== "inseguro" && soporte !== "sin-api";
  const conCamara = modo === "CAMARA";

  return (
    <section ref={panelRef} aria-labelledby="importar-qr-heading">
      <div className="flex flex-col gap-3 px-4 py-4 sm:px-5 @3xl:flex-row @3xl:items-center @3xl:gap-6">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className="tone-tile" data-tone={importando ? "success" : "neutral"} aria-hidden>
            <QrCode />
          </span>
          <div className="min-w-0">
            <h3 id="importar-qr-heading" className="text-sm font-semibold text-zinc-900">
              {importando ? "Receta importada con QR" : "Con el QR o el link de la receta"}
            </h3>
            <p className="mt-0.5 text-[0.8125rem] text-zinc-500">
              {TEXTO_POR_MODO[modo].ayuda}
            </p>
          </div>
        </div>
        <form ref={formRef} action={formAction} onSubmit={handleSubmit} className="flex w-full flex-wrap items-center gap-2 @3xl:w-[26rem] @3xl:flex-none">
          <label htmlFor={inputId} className="sr-only">
            QR o link de la receta
          </label>
          <input
            id={inputId}
            ref={inputRef}
            name="codigo"
            type="text"
            required
            autoFocus={autoEnfocar}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="go"
            readOnly={isPending}
            onPaste={() => {
              pegado.current = true;
            }}
            onChange={alCambiarTexto}
            aria-invalid={entradaInvalida ? true : undefined}
            aria-describedby={mostrarError ? errorId : undefined}
            placeholder={TEXTO_POR_MODO[modo].placeholder}
            className="input min-w-0 flex-1"
          />
          {/* Hidden submit button so Enter and Safari <16 fallback submit through the form. */}
          <button type="submit" disabled={isPending} hidden tabIndex={-1} aria-hidden />
          {isPending ? <span className="spinner" aria-hidden title={MENSAJE_ANUNCIO_LEYENDO} /> : null}
          {soporte === null || !conCamara ? null : (
            <button
              ref={botonCamaraRef}
              type="button"
              onClick={abrirCamara}
              disabled={!camaraDisponible || isPending}
              aria-label="Escanear con la cámara"
              title="Escanear con la cámara"
              aria-expanded={camaraDisponible ? camaraAbierta : undefined}
              aria-describedby={camaraDisponible ? undefined : avisoCamaraId}
              className="btn btn-secondary px-5 py-2"
            >
              <Camera className="size-5" aria-hidden />
            </button>
          )}
          {importando ? (
            <button type="button" onClick={handleDescartar} className="btn btn-ghost">
              <X className="size-4" aria-hidden />
              Descartar
            </button>
          ) : null}
          <p role="status" className="sr-only">
            {anuncio}
          </p>
        </form>
      </div>
      {/* Outside the form so changing it never submits; after the input in tab order so USB scans land in the input. */}
      <div className="flex items-center justify-end gap-2 px-4 pb-3 text-[0.8125rem] text-zinc-500 sm:px-5">
        <label htmlFor={selectorEquipoId}>En este equipo</label>
        <select
          id={selectorEquipoId}
          value={eleccionEquipo}
          onChange={(event) => alElegirEnEquipo(event.target.value as EleccionEquipoLectorQr)}
          className="input input-sm w-auto"
        >
          <option value={ELECCION_EQUIPO_SEGUN_FARMACIA}>Según la farmacia ({ETIQUETA_MODO_LECTOR_QR[modoLectorFarmacia]})</option>
          {MODOS_LECTOR_QR.map((opcion) => (
            <option key={opcion} value={opcion}>
              {ETIQUETA_MODO_LECTOR_QR[opcion]}
            </option>
          ))}
        </select>
      </div>
      {conCamara && soporte !== null && !camaraDisponible ? (
        <p id={avisoCamaraId} className="px-4 pb-4 text-[0.8125rem] text-zinc-500 sm:px-5">
          {mensajeEstadoCamara(soporte)}
        </p>
      ) : null}
      {conCamara && camaraAbierta ? (
        <div className="px-4 pb-4 sm:px-5">
          <EscanerQrCamara onLeido={alLeerConCamara} onCerrar={alCerrarCamara} onAnunciar={setAnuncioCamara} />
        </div>
      ) : null}
      {mostrarError ? (
        <div className="px-4 pb-4 sm:px-5">
          <div id={errorId} role="alert" className="alert alert-danger">
            <AlertCircle aria-hidden />
            <p>{state.message}</p>
          </div>
        </div>
      ) : null}
    </section>
  );
}
