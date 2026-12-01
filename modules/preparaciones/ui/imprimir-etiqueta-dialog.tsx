"use client";

/**
 * Label size/position dialog (openspec/specs/hoja-etiquetas/spec.md). Plain numbers only (no Prisma Decimals across the client boundary).
 */
import { useEffect, useId, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from "react";
import Link from "next/link";
import { ArrowRight, CircleAlert, CircleCheck, Printer, TriangleAlert } from "lucide-react";
import { ReauthAwareForm } from "@/modules/auth/ui/reauth-aware-form";
import { conservarCelda, grillaHoja } from "@/modules/etiqueta-tamanos/domain/etiqueta-hoja";
import type { Celda, HojaEtiqueta } from "@/modules/etiqueta-tamanos/domain/etiqueta-hoja";
import { formatearTamano } from "@/modules/etiqueta-tamanos/domain/etiqueta-tamano";
import type { EtiquetaTamano } from "@/modules/etiqueta-tamanos/domain/etiqueta-tamano";
import { celdaPorDefecto, type UltimaImpresion } from "../domain/celda-por-defecto";
import { hrefEtiquetaPdf, hrefEtiquetasPdf } from "../domain/etiqueta";
import type { PreparacionActionState } from "./action-state";
import { PosicionEnHoja } from "./posicion-en-hoja";
import { TipoVencimientoSelect } from "./tipo-vencimiento-select";

export const CLASE_DIALOG =
  "card m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] p-0 text-left text-foreground shadow-lg backdrop:bg-black/40 dark:border-zinc-800 dark:bg-zinc-900";

const CELDA_INICIAL: Celda = { columna: 1, fila: 1 };

/** Close on backdrop only when both press and click land on the dialog (not a text-selection drag). */
export function useCierrePorFondo(dialogRef: RefObject<HTMLDialogElement | null>) {
  const presionoFondoRef = useRef(false);
  return {
    onPointerDown: (event: PointerEvent<HTMLDialogElement>) => {
      presionoFondoRef.current = event.target === event.currentTarget;
    },
    onClick: (event: MouseEvent<HTMLDialogElement>) => {
      const cerrarPorFondo = presionoFondoRef.current && event.target === event.currentTarget;
      presionoFondoRef.current = false;
      if (cerrarPorFondo) dialogRef.current?.close();
    },
  };
}

function useAbrirAlMontar(dialogRef: RefObject<HTMLDialogElement | null>, abrirAlMontar: boolean) {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (abrirAlMontar && dialog && !dialog.open) dialog.showModal();
  }, [dialogRef, abrirAlMontar]);
}

function tamanoElegido(tamanos: readonly EtiquetaTamano[], elegido: string | undefined): EtiquetaTamano | undefined {
  return tamanos.find((t) => t.id === elegido) ?? tamanos[0];
}

function abrirPdf(href: string) {
  window.open(href, "_blank", "noreferrer");
}

function SinTamanos() {
  return (
    <div role="note" className="alert alert-warn">
      <TriangleAlert aria-hidden />
      <p>No hay tamaños de etiqueta activos que entren en la hoja. Solicite al administrador que habilite uno.</p>
    </div>
  );
}

/** R10: a browser's "fit to page" shifts the grid, so the print must be at real size. */
function AvisoTamanoReal() {
  return (
    <p role="note" className="mt-3 flex items-start gap-1.5 text-xs text-zinc-600">
      <TriangleAlert className="mt-px size-3.5 shrink-0 text-amber-600" aria-hidden />
      Imprimí en tamaño real (100 %). Si la impresión se ajusta a la página, la etiqueta se corre.
    </p>
  );
}

function OpcionesTamano({ tamanos }: { tamanos: readonly EtiquetaTamano[] }) {
  return tamanos.map((tamano) => (
    <option key={tamano.id} value={tamano.id}>
      {formatearTamano(tamano)}
    </option>
  ));
}

export interface ImprimirEtiquetaDialogProps {
  preparacionId?: string;
  pdfUrl?: string;
  tamanos: readonly EtiquetaTamano[];
  hoja: HojaEtiqueta;
  variant?: "primary" | "secondary";
  small?: boolean;
  abrirAlMontar?: boolean;
  reimprimir?: boolean;
  colorFondo?: string | null;
  onImpreso?: () => void;
}

export function ImprimirEtiquetaDialog({
  preparacionId,
  pdfUrl,
  tamanos,
  hoja,
  variant = "secondary",
  small = true,
  abrirAlMontar = false,
  reimprimir = false,
  colorFondo,
  onImpreso,
}: ImprimirEtiquetaDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cierrePorFondo = useCierrePorFondo(dialogRef);
  const tituloId = useId();
  const selectId = useId();
  const [elegido, setElegido] = useState("");
  const [celdaElegida, setCeldaElegida] = useState<Celda>(CELDA_INICIAL);
  useAbrirAlMontar(dialogRef, abrirAlMontar);

  const tamano = tamanoElegido(tamanos, elegido);
  const sinTamanos = !tamano;
  const celda = tamano ? conservarCelda(grillaHoja(hoja, tamano), celdaElegida) : CELDA_INICIAL;

  function cerrar() {
    dialogRef.current?.close();
  }

  /** R8: a new size keeps the chosen cell if it still fits its grid, else falls back to 1 / 1. */
  function cambiarTamano(id: string) {
    const nuevo = tamanos.find((t) => t.id === id);
    setElegido(id);
    if (nuevo) setCeldaElegida(conservarCelda(grillaHoja(hoja, nuevo), celda));
  }

  function imprimir() {
    if (!tamano) return;
    abrirPdf(
      pdfUrl
        ? `${pdfUrl}?tamano=${encodeURIComponent(tamano.id)}&columna=${celda.columna}&fila=${celda.fila}`
        : hrefEtiquetaPdf(preparacionId ?? "", tamano.id, celda),
    );
    cerrar();
    onImpreso?.();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => dialogRef.current?.showModal()}
        aria-haspopup="dialog"
        className={`btn ${variant === "primary" ? "btn-primary" : "btn-secondary"}${small ? " btn-sm sm:relative sm:w-44 sm:justify-center sm:px-8" : ""}`}
      >
        <Printer className={small ? "size-3.5 sm:absolute sm:left-2.5" : "size-4"} aria-hidden />
        {reimprimir ? "Reimprimir" : "Imprimir etiqueta"}
      </button>
      <dialog ref={dialogRef} aria-labelledby={tituloId} {...cierrePorFondo} className={`${CLASE_DIALOG} max-w-md`}>
        <div className="p-5">
          <h2 id={tituloId} className="mb-3 text-lg font-semibold">
            Seleccionar tamaño y posición
          </h2>

          {tamano ? (
            <div className="flex flex-col gap-4">
              <div className="field">
                <label htmlFor={selectId} className="field-label">
                  Tamaño
                </label>
                <select id={selectId} value={tamano.id} onChange={(event) => cambiarTamano(event.target.value)} className="input">
                  <OpcionesTamano tamanos={tamanos} />
                </select>
              </div>
              <div className="field">
                <span className="field-label flex items-center gap-1.5">
                  Posición en la hoja
                  {colorFondo ? (
                    <span
                      className="inline-block size-3 shrink-0 rounded-full border border-zinc-300"
                      style={{ backgroundColor: colorFondo }}
                      title="Etiqueta con fondo de color"
                      aria-label="Etiqueta con fondo de color"
                    />
                  ) : null}
                </span>
                <PosicionEnHoja hoja={hoja} tamano={tamano} celda={celda} onChange={setCeldaElegida} colorFondo={colorFondo} />
              </div>
            </div>
          ) : (
            <SinTamanos />
          )}
          {tamano ? <AvisoTamanoReal /> : null}

          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={cerrar} className="btn btn-secondary btn-sm">
              Cancelar
            </button>
            <button type="button" onClick={imprimir} disabled={sinTamanos} className="btn btn-primary btn-sm">
              Imprimir
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}

export interface EtiquetaDeItemParaImprimir {
  preparacionId: string;
  numero: number;
  nombre: string;
  /** Why it can no longer be printed (R22); listed disabled with this reason. */
  noImprimible?: string | null;
  colorFondo?: string | null;
  impresa?: boolean;
}

export interface ConfirmacionDeEtiquetas {
  recetaId: string;
  items: readonly { preparacionId: string; numero: number; nombre: string; colorFondo?: string | null }[];
  mesesVencimiento: number;
  confirmar: (prevState: PreparacionActionState, formData: FormData) => Promise<PreparacionActionState>;
  deshabilitado: boolean;
  incluirExcipientes: boolean;
}

export interface SeleccionarEtiquetasDialogProps {
  etiquetas: readonly EtiquetaDeItemParaImprimir[];
  /** Empty without `etiquetas.imprimir` (confirmation then asks only vencimiento). */
  tamanos: readonly EtiquetaTamano[];
  hoja: HojaEtiqueta;
  abrirAlMontar?: boolean;
  confirmacion?: ConfirmacionDeEtiquetas;
  onConfirmadasEImpresas?: () => void;
  small?: boolean;
}

export function SeleccionarEtiquetasDialog({ etiquetas, tamanos, hoja, abrirAlMontar = false, confirmacion, onConfirmadasEImpresas, small = false }: SeleccionarEtiquetasDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cierrePorFondo = useCierrePorFondo(dialogRef);
  const tituloId = useId();
  const campoId = useId();
  const [elegidos, setElegidos] = useState<Record<string, string>>({});
  const [celdas, setCeldas] = useState<Record<string, Celda>>({});
  const [impresas, setImpresas] = useState<ReadonlySet<string>>(new Set());
  // R11: the last etiqueta sent to print, kept only while this page is open.
  const [ultima, setUltima] = useState<UltimaImpresion | null>(null);
  const [pdfBloqueado, setPdfBloqueado] = useState<string | null>(null);
  // Bumped on every closing: the native <dialog> stays mounted, and so would the confirmation's last error.
  const [apertura, setApertura] = useState(0);
  // Tab opened during the click (user gesture, avoids popup blocker), pointed at the PDF once confirmed.
  const ventanaRef = useRef<Window | null>(null);
  const hrefConfirmacionRef = useRef<string | null>(null);
  useAbrirAlMontar(dialogRef, abrirAlMontar && !confirmacion?.deshabilitado);

  function cerrarVentanaVacia() {
    const ventana = ventanaRef.current;
    ventanaRef.current = null;
    if (ventana && !ventana.closed) ventana.close();
  }

  // R11: closing the dialog forgets the positions (nothing is persisted).
  function alCerrar() {
    setApertura((n) => n + 1);
    setCeldas({});
    setUltima(null);
    setPdfBloqueado(null);
    cerrarVentanaVacia();
  }

  function cerrar() {
    dialogRef.current?.close();
  }

  const sinTamanos = tamanos.length === 0;
  const filas: readonly EtiquetaDeItemParaImprimir[] = confirmacion ? confirmacion.items : etiquetas;
  const imprimibles = etiquetas.filter((e) => !e.noImprimible);
  const todasImpresas = !confirmacion && imprimibles.length > 0 && imprimibles.every((e) => impresas.has(e.preparacionId));
  const yaImpresas = !confirmacion && imprimibles.length > 0 && imprimibles.every((e) => e.impresa || impresas.has(e.preparacionId));

  // Before confirming, rows share one sheet (R14); on reprint, R11 defaults after the last printed cell.
  const estados = new Map<string, { tamano: EtiquetaTamano; celda: Celda }>();
  const previaPorTamano = new Map<string, UltimaImpresion>();
  for (const { preparacionId, noImprimible } of filas) {
    const tamano = noImprimible ? undefined : tamanoElegido(tamanos, elegidos[preparacionId]);
    if (!tamano) continue;
    const grilla = grillaHoja(hoja, tamano);
    const porDefecto = celdaPorDefecto(grilla, tamano.id, confirmacion ? (previaPorTamano.get(tamano.id) ?? null) : ultima);
    const celda = conservarCelda(grilla, celdas[preparacionId] ?? porDefecto);
    previaPorTamano.set(tamano.id, { tamanoId: tamano.id, celda });
    estados.set(preparacionId, { tamano, celda });
  }

  function hrefConfirmacion(): string | null {
    if (!confirmacion || estados.size === 0) return null;
    return hrefEtiquetasPdf(
      confirmacion.items.flatMap(({ preparacionId }) => {
        const fila = estados.get(preparacionId);
        return fila ? [{ preparacionId, tamanoId: fila.tamano.id, celda: fila.celda }] : [];
      }),
    );
  }

  function cambiarTamano(preparacionId: string, id: string) {
    const nuevo = tamanos.find((t) => t.id === id);
    const propia = celdas[preparacionId];
    setElegidos((anteriores) => ({ ...anteriores, [preparacionId]: id }));
    if (propia && nuevo) setCeldas((anteriores) => ({ ...anteriores, [preparacionId]: conservarCelda(grillaHoja(hoja, nuevo), propia) }));
  }

  function imprimir(preparacionId: string) {
    const fila = estados.get(preparacionId);
    if (!fila) return;
    abrirPdf(hrefEtiquetaPdf(preparacionId, fila.tamano.id, fila.celda));
    // Freeze the printed cell on its row so it does not follow the next-cell default once printed.
    setCeldas((anteriores) => ({ ...anteriores, [preparacionId]: fila.celda }));
    setUltima({ tamanoId: fila.tamano.id, celda: fila.celda });
    setImpresas((anteriores) => new Set(anteriores).add(preparacionId));
  }

  /** Open the tab after "who is acting" in a cuenta de sector, while the click still counts as a user gesture. */
  function abrirVentanaParaPdf() {
    hrefConfirmacionRef.current = hrefConfirmacion();
    if (!hrefConfirmacionRef.current || (ventanaRef.current && !ventanaRef.current.closed)) return;
    const ventana = window.open("", "_blank");
    if (ventana) ventana.document.title = "Generando etiquetas…";
    ventanaRef.current = ventana;
  }

  async function confirmarEImprimir(prevState: PreparacionActionState, formData: FormData): Promise<PreparacionActionState> {
    const state = await confirmacion!.confirmar(prevState, formData);
    // Keep the tab across re-auth; a "who is acting" prompt closes it below and reopens via abrirVentanaParaPdf.
    if (state.status === "reauth-required") return state;
    const href = hrefConfirmacionRef.current;
    if (state.status !== "success" || !href) {
      cerrarVentanaVacia();
      return state;
    }
    const ventana = ventanaRef.current && !ventanaRef.current.closed ? ventanaRef.current : window.open(href, "_blank");
    ventanaRef.current = null;
    if (ventana) {
      ventana.location.href = href;
      cerrar();
      setImpresas(new Set(confirmacion!.items.map((i) => i.preparacionId)));
      onConfirmadasEImpresas?.();
    } else {
      setPdfBloqueado(href);
    }
    return state;
  }

  const lista = (
    <ul className="flex flex-col divide-y divide-zinc-100 dark:divide-zinc-800">
      {filas.map(({ preparacionId, numero, nombre, noImprimible, colorFondo }) => {
        const selectId = `${campoId}-${preparacionId}`;
        if (noImprimible) {
          return (
            <li key={preparacionId} className="flex flex-col gap-1 py-3 opacity-70">
              <p className="min-w-0 truncate text-sm font-medium">
                Ítem {numero}: {nombre}
              </p>
              <p className="text-xs text-zinc-500">{noImprimible}</p>
            </li>
          );
        }
        const fila = estados.get(preparacionId);
        if (!fila && !confirmacion) return null;
        return (
          <li key={preparacionId} className="flex flex-col gap-3 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <p className="min-w-0 truncate text-sm font-medium">
                  Ítem {numero}: {nombre}
                </p>
                {colorFondo ? (
                  <span
                    className="inline-block size-3 shrink-0 rounded-full border border-zinc-300"
                    style={{ backgroundColor: colorFondo }}
                    title="Etiqueta con fondo de color"
                    aria-label="Etiqueta con fondo de color"
                  />
                ) : null}
              </div>
              {impresas.has(preparacionId) ? (
                <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-emerald-700">
                  <CircleCheck className="size-3.5" aria-hidden />
                  Impresa
                </span>
              ) : null}
            </div>
            {fila ? (
              <div className="field">
                <label htmlFor={`${selectId}-tamano`} className="field-label">
                  Tamaño de la etiqueta
                </label>
                {/* No `name`: size only drives the print, not sent with confirmation. */}
                <select id={`${selectId}-tamano`} value={fila.tamano.id} onChange={(event) => cambiarTamano(preparacionId, event.target.value)} className="input min-w-0">
                  <OpcionesTamano tamanos={tamanos} />
                </select>
              </div>
            ) : null}
            {confirmacion ? (
              <TipoVencimientoSelect id={`${selectId}-vencimiento`} name={`tipoVencimiento_${preparacionId}`} label="Vencimiento" mesesEstandar={confirmacion.mesesVencimiento} />
            ) : null}
            {fila ? (
              <div className="field">
                <span className="field-label flex items-center gap-1.5">
                  Posición en la hoja
                  {colorFondo ? (
                    <span
                      className="inline-block size-3 shrink-0 rounded-full border border-zinc-300"
                      style={{ backgroundColor: colorFondo }}
                      title="Etiqueta con fondo de color"
                      aria-label="Etiqueta con fondo de color"
                    />
                  ) : null}
                </span>
                <PosicionEnHoja
                  hoja={hoja}
                  tamano={fila.tamano}
                  celda={fila.celda}
                  onChange={(celda) => setCeldas((anteriores) => ({ ...anteriores, [preparacionId]: celda }))}
                  etiqueta={`Posición en la hoja de la etiqueta del ítem ${numero}`}
                  colorFondo={colorFondo}
                />
              </div>
            ) : null}
            {confirmacion || !fila ? null : (
              <button type="button" onClick={() => imprimir(preparacionId)} className="btn btn-primary btn-sm self-start">
                <Printer className="size-3.5" aria-hidden />
                Imprimir
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );

  return (
    <>
      <button type="button" onClick={() => dialogRef.current?.showModal()} aria-haspopup="dialog" disabled={confirmacion?.deshabilitado} className={`btn btn-primary${small ? " btn-sm" : ""}`}>
        <Printer className={small ? "size-3.5" : "size-4"} aria-hidden />
        {small ? "Imprimir" : yaImpresas ? "Reimprimir etiquetas" : "Imprimir etiquetas"}
      </button>
      <dialog ref={dialogRef} aria-labelledby={tituloId} {...cierrePorFondo} onClose={alCerrar} className={`${CLASE_DIALOG} max-w-xl overflow-y-auto`}>
        <div className="p-5">
          <h2 id={tituloId} className="text-lg font-semibold">
            Imprimir etiquetas
          </h2>
          <p className="mb-3 text-sm text-zinc-500">
            {confirmacion
              ? "Elegí el tamaño, el vencimiento y la posición en la hoja de cada etiqueta. Se imprimen todas juntas, en un solo PDF."
              : "Elegí el tamaño y la posición en la hoja de cada etiqueta. Cada una se abre en una pestaña nueva."}
          </p>

          {pdfBloqueado ? (
            <div role="alert" className="alert alert-warn mb-3">
              <TriangleAlert aria-hidden />
              <p>
                El navegador bloqueó la pestaña de las etiquetas.{" "}
                <a href={pdfBloqueado} target="_blank" rel="noreferrer" className="font-medium underline">
                  Abrir etiquetas
                </a>
              </p>
            </div>
          ) : null}

          {confirmacion ? (
            <ReauthAwareForm
              key={apertura}
              action={confirmarEImprimir}
              accion={["preparaciones.confirmar", "etiquetas.generar"]}
              antesDeEnviar={abrirVentanaParaPdf}
              submitLabel={sinTamanos ? "Confirmar" : "Imprimir"}
              pendingLabel={sinTamanos ? "Confirmando…" : "Imprimiendo…"}
              className="flex flex-col gap-4"
              extraActions={
                <button type="button" onClick={cerrar} className="btn btn-secondary">
                  Cancelar
                </button>
              }
            >
              <input type="hidden" name="recetaId" value={confirmacion.recetaId} />
              <input type="hidden" name="incluirExcipientes" value={confirmacion.incluirExcipientes ? "1" : "0"} />
              {lista}
              {sinTamanos ? null : <AvisoTamanoReal />}
              <div role="note" className="alert alert-warn">
                <CircleAlert aria-hidden />
                <p>Al imprimir, se registran todos los ítems en el libro recetario y se descuenta el stock. No se puede deshacer.</p>
              </div>
            </ReauthAwareForm>
          ) : (
            <>
              {sinTamanos ? <SinTamanos /> : lista}
              {sinTamanos ? null : <AvisoTamanoReal />}

              <div className="mt-4 flex justify-end gap-2">
                <button type="button" onClick={cerrar} className="btn btn-secondary btn-sm">
                  Cerrar
                </button>
                {todasImpresas ? (
                  <Link href="/preparaciones?estado=CONFIRMADA" className="btn btn-primary btn-sm">
                    Ir a confirmadas
                    <ArrowRight className="size-3.5" aria-hidden />
                  </Link>
                ) : null}
              </div>
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
