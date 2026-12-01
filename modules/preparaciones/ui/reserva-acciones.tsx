"use client";

/** Stock reservation and label actions in the toma workspace (openspec/specs/reserva-stock-preparacion/spec.md). */
import { useId, useRef, useState } from "react";
import { CircleAlert, TriangleAlert, X } from "lucide-react";
import { ReauthAwareForm } from "@/modules/auth/ui/reauth-aware-form";
import { SimpleForm } from "@/shared/ui/simple-form";
import { NumeroInput } from "@/shared/ui/numero-input";
import { toast } from "@/shared/ui/toast";
import { CoFirmaDt, type CoFirmaDtOpcion } from "@/shared/ui/co-firma-dt";
import type { HojaEtiqueta } from "@/modules/etiqueta-tamanos/domain/etiqueta-hoja";
import type { EtiquetaTamano } from "@/modules/etiqueta-tamanos/domain/etiqueta-tamano";
import { MOTIVO_AJUSTE_LABELS } from "@/modules/stock/domain/partida";
import { MOTIVOS_PERDIDA } from "../domain/perdida";
import { confirmarReservasRecetaAction, liberarReservaStockAction, recalcularReservaStockAction, registrarPerdidaReservaAction } from "./actions";
import type { PreparacionActionState } from "./action-state";
import { EtiquetaImpresaDialog } from "./etiqueta-impresa-dialog";
import { SeleccionarEtiquetasDialog, type EtiquetaDeItemParaImprimir } from "./imprimir-etiqueta-dialog";

/** Toast fired here on resolve rather than in onSuccess because revalidatePath unmounts the form before the effect runs. */
async function liberarReservaConToast(prevState: PreparacionActionState, formData: FormData): Promise<PreparacionActionState> {
  const state = await liberarReservaStockAction(prevState, formData);
  if (state.status === "success" && state.message) toast(state.message);
  return state;
}

export function LiberarReservaForm({ preparacionId }: { preparacionId: string }) {
  return (
    <ReauthAwareForm
      action={liberarReservaConToast}
      accion="preparaciones.descartar"
      submitLabel="Liberar reserva"
      pendingLabel="Liberando…"
      submitVariant="secondary"
      submitSize="sm"
      layout="inline"
    >
      <input type="hidden" name="preparacionId" value={preparacionId} />
    </ReauthAwareForm>
  );
}

export function RecalcularReservaForm({ preparacionId }: { preparacionId: string }) {
  return (
    <ReauthAwareForm action={recalcularReservaStockAction} accion="preparaciones.confirmar" submitLabel="Recalcular reserva" pendingLabel="Recalculando…" submitVariant="secondary" submitSize="sm" layout="inline">
      <input type="hidden" name="preparacionId" value={preparacionId} />
    </ReauthAwareForm>
  );
}

export interface EtiquetasDeRecetaProps {
  recetaId: string;
  porConfirmar: number;
  todasReservadas: boolean;
  sinAlcance: readonly number[];
  puedeConfirmar: boolean;
  puedeImprimir: boolean;
  tamanos: readonly EtiquetaTamano[];
  hoja: HojaEtiqueta;
  etiquetas: readonly EtiquetaDeItemParaImprimir[];
  aConfirmar: readonly { preparacionId: string; numero: number; nombre: string; colorFondo?: string | null }[];
  mesesVencimiento: number;
  abrirAlMontar?: boolean;
  incluirExcipientesPredeterminado: boolean;
}

export function EtiquetasDeReceta({
  recetaId,
  porConfirmar,
  todasReservadas,
  sinAlcance,
  puedeConfirmar,
  puedeImprimir,
  tamanos,
  hoja,
  etiquetas,
  aConfirmar,
  mesesVencimiento,
  abrirAlMontar = false,
  incluirExcipientesPredeterminado,
}: EtiquetasDeRecetaProps) {
  const [incluirExcipientes, setIncluirExcipientes] = useState(incluirExcipientesPredeterminado);
  const [aperturaSiguiente, setAperturaSiguiente] = useState(0);

  async function confirmar(prevState: PreparacionActionState, formData: FormData): Promise<PreparacionActionState> {
    const state = await confirmarReservasRecetaAction(prevState, formData);
    if (state.status === "success" && state.message) toast(state.message);
    return state;
  }

  const confirmando = porConfirmar > 0;
  if (confirmando ? !puedeConfirmar : !puedeImprimir || etiquetas.length === 0) return null;

  // Same tree in both phases (the note's slot may be empty): the open dialog must not remount when the confirmation
  // re-renders the page with nothing left to confirm.
  return (
    <div className="panel flex flex-wrap items-center justify-end gap-x-4 gap-y-2 px-4 py-3 sm:px-5">
      {confirmando ? (
        <label className="toggle-switch mr-auto min-h-0 items-start rounded-lg border border-zinc-200 px-3 py-2 text-[0.8125rem] text-zinc-700 dark:border-zinc-800">
          <input type="checkbox" role="switch" className="mt-0.5" checked={incluirExcipientes} onChange={(e) => setIncluirExcipientes(e.target.checked)} />
          <span>
            Incluir excipientes en la etiqueta
            <span className="mt-0.5 block text-xs text-zinc-500">Se agregan a la fórmula, aclarando que son excipientes.</span>
          </span>
        </label>
      ) : null}
      {!confirmando ? null : todasReservadas && sinAlcance.length > 0 ? (
        <p className="text-sm text-red-700">Recalculá la reserva {sinAlcance.length === 1 ? `del ítem ${sinAlcance[0]}` : `de los ítems ${sinAlcance.join(", ")}`} para imprimir las etiquetas.</p>
      ) : todasReservadas ? (
        <p className="flex items-center gap-1.5 text-sm text-zinc-600">
          <CircleAlert className="size-4 shrink-0 text-amber-600" aria-hidden />
          Al imprimir, se registran todos los ítems en el libro recetario y se descuenta el stock.
        </p>
      ) : (
        <p className="text-sm text-zinc-500">Reservá el stock de todos los ítems para imprimir las etiquetas.</p>
      )}
      <SeleccionarEtiquetasDialog
        etiquetas={etiquetas}
        tamanos={puedeImprimir ? tamanos : []}
        hoja={hoja}
        abrirAlMontar={abrirAlMontar}
        confirmacion={
          confirmando
            ? { recetaId, items: aConfirmar, mesesVencimiento, confirmar, deshabilitado: !todasReservadas || sinAlcance.length > 0, incluirExcipientes }
            : undefined
        }
        onConfirmadasEImpresas={() => setAperturaSiguiente((n) => n + 1)}
      />
      <EtiquetaImpresaDialog apertura={aperturaSiguiente} />
    </div>
  );
}

export interface PartidaReservada {
  partidaId: string;
  drogaNombre: string;
  lote: string;
  cantidad: string;
  unidadSimbolo: string;
}

export interface PerdidaReservaDialogProps {
  preparacionId: string;
  partidas: readonly PartidaReservada[];
  dts: readonly CoFirmaDtOpcion[];
  operadorEsDt: boolean;
  itemNombre: string;
}

export function PerdidaReservaDialog({ preparacionId, partidas, dts, operadorEsDt, itemNombre }: PerdidaReservaDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const tituloId = useId();
  const campoId = useId();
  // Bumped on every closing: the next opening starts with an empty form.
  const [apertura, setApertura] = useState(0);

  function cerrar() {
    dialogRef.current?.close();
  }

  return (
    <>
      <button type="button" onClick={() => dialogRef.current?.showModal()} aria-haspopup="dialog" className="btn btn-secondary btn-sm">
        <TriangleAlert className="size-3.5" aria-hidden />
        Registrar pérdida
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={tituloId}
        onClose={() => setApertura((n) => n + 1)}
        className="card m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-2xl p-0 text-left text-foreground shadow-lg backdrop:bg-black/40 dark:border-zinc-800 dark:bg-zinc-900"
      >
        <div className="flex flex-col gap-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id={tituloId} className="text-lg font-semibold">
                Registrar pérdida
              </h2>
              <p className="truncate text-sm text-zinc-500">{itemNombre}</p>
            </div>
            <button type="button" onClick={cerrar} aria-label="Cerrar" className="btn btn-ghost btn-sm">
              <X className="size-4" aria-hidden />
            </button>
          </div>
          <p className="text-sm text-zinc-600">
            Se descuenta de la partida como un ajuste, vinculado a esta preparación. Después la reserva se recalcula sola sobre todas las partidas de la droga;
            solo si no queda stock suficiente deja de alcanzar. Requiere la contraseña del Director Técnico.
          </p>
          <SimpleForm
            key={apertura}
            action={registrarPerdidaReservaAction}
            accion="preparaciones.confirmar"
            submitLabel="Registrar pérdida"
            pendingLabel="Registrando…"
            submitVariant="danger-solid"
            className="flex flex-col gap-4"
            extraActions={
              <button type="button" onClick={cerrar} className="btn btn-secondary">
                Cancelar
              </button>
            }
            onSuccess={(state) => {
              if (state.message) toast(state.message);
              cerrar();
            }}
          >
            <input type="hidden" name="preparacionId" value={preparacionId} />
            <div className="field">
              <label htmlFor={`${campoId}-partida`} className="field-label">
                Partida reservada
              </label>
              <select id={`${campoId}-partida`} name="partidaId" required className="input">
                {partidas.map((p) => (
                  <option key={p.partidaId} value={p.partidaId}>
                    {p.drogaNombre} · lote {p.lote} (reservado {p.cantidad} {p.unidadSimbolo})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="field">
                <label htmlFor={`${campoId}-cantidad`} className="field-label">
                  Cantidad perdida
                </label>
                <NumeroInput id={`${campoId}-cantidad`} name="cantidad" required className="input font-mono" />
                <p className="field-help">En la misma unidad que la reserva.</p>
              </div>
              <div className="field">
                <label htmlFor={`${campoId}-motivo`} className="field-label">
                  Motivo
                </label>
                <select id={`${campoId}-motivo`} name="motivoAjuste" required className="input">
                  {MOTIVOS_PERDIDA.map((motivo) => (
                    <option key={motivo} value={motivo}>
                      {MOTIVO_AJUSTE_LABELS[motivo]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field">
              <label htmlFor={`${campoId}-observacion`} className="field-label">
                Observación (opcional)
              </label>
              <input id={`${campoId}-observacion`} name="observacion" type="text" className="input" />
            </div>
            <CoFirmaDt dts={dts} operadorEsDt={operadorEsDt} idSuffix={`-${campoId}`} />
          </SimpleForm>
        </div>
      </dialog>
    </>
  );
}
