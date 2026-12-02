"use client";

/** Rendered in a portal because the pesaje trigger sits inside another form, and `<form>` elements cannot nest. */
import { useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, X } from "lucide-react";
import type { HojaEtiqueta } from "@/modules/etiqueta-tamanos/domain/etiqueta-hoja";
import type { EtiquetaTamano } from "@/modules/etiqueta-tamanos/domain/etiqueta-tamano";
import { ImprimirEtiquetaDialog } from "@/modules/preparaciones/ui/imprimir-etiqueta-dialog";
import { hrefEtiquetaLotePdf } from "../domain/etiqueta-lote";
import { ElaborarLoteForm, type ElaborarLoteFormProps } from "./elaborar-lote-form/elaborar-lote-form";
import { datosParaElaborarAction, opcionesEtiquetaLoteAction } from "./actions";

type Contenido =
  | { status: "listo"; inicial: ElaborarLoteFormProps["inicial"] }
  | { status: "error"; message: string }
  | { status: "elaborado"; partidaId: string; message: string | undefined; impresion: { tamanos: EtiquetaTamano[]; hoja: HojaEtiqueta } | null };

export interface ElaborarLoteDialogProps {
  label: string;
  icon: ReactNode;
  className: string;
  title?: string;
  drogaId?: string;
  partidaId?: string;
  onElaborado?: (partidaId: string) => void;
}

export function ElaborarLoteDialog({ label, icon, className, title, drogaId, partidaId, onElaborado }: ElaborarLoteDialogProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  // Bumped on every opening and closing: a late answer from a previous opening is ignored.
  const aperturaRef = useRef(0);
  const tituloId = useId();
  const [abierto, setAbierto] = useState(false);
  const [contenido, setContenido] = useState<Contenido | null>(null);
  const elaboradaRef = useRef<string | null>(null);

  async function abrir() {
    const apertura = ++aperturaRef.current;
    setContenido(drogaId ? null : { status: "listo", inicial: null });
    setAbierto(true);
    if (!drogaId) return;
    const respuesta = await datosParaElaborarAction(drogaId);
    if (aperturaRef.current !== apertura) return;
    setContenido(
      respuesta.status === "error" ? respuesta : { status: "listo", inicial: { datos: respuesta.datos, tipo: "DILUCION", partidaId: partidaId ?? null } },
    );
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
      <button type="button" onClick={abrir} aria-haspopup="dialog" title={title} className={className}>
        {icon}
        {label}
      </button>
      {abierto
        ? createPortal(
            <dialog
              ref={(el) => {
                dialogRef.current = el;
                if (el && !el.open) el.showModal();
              }}
              aria-labelledby={tituloId}
              onClose={() => {
                aperturaRef.current++;
                setAbierto(false);
                setContenido(null);
                const elaborada = elaboradaRef.current;
                elaboradaRef.current = null;
                if (elaborada) {
                  if (onElaborado) onElaborado(elaborada);
                  else router.refresh();
                }
              }}
              onSubmit={(event) => event.stopPropagation()}
              className="card m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-4xl p-0 text-left text-foreground shadow-lg backdrop:bg-black/40 dark:border-zinc-800 dark:bg-zinc-900"
            >
              <div className="flex flex-col gap-4 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 id={tituloId} className="text-lg font-semibold">
                      Elaborar lote
                    </h2>
                    <p className="text-sm text-zinc-500">Descuenta los lotes que usa y entra al stock como una partida nueva.</p>
                  </div>
                  <button type="button" onClick={cerrar} aria-label="Cerrar" className="btn btn-ghost btn-sm">
                    <X className="size-4" aria-hidden />
                  </button>
                </div>

                {contenido === null ? (
                  <p role="status" className="text-sm text-zinc-500">
                    Cargando lotes…
                  </p>
                ) : contenido.status === "elaborado" ? (
                  <>
                    <div role="status" className="alert alert-success">
                      <CircleCheck aria-hidden />
                      <p>{contenido.message ?? "Lote elaborado."}</p>
                    </div>
                    <div className="flex flex-wrap justify-end gap-2">
                      {contenido.impresion ? (
                        <ImprimirEtiquetaDialog
                          pdfUrl={hrefEtiquetaLotePdf(contenido.partidaId)}
                          tamanos={contenido.impresion.tamanos}
                          hoja={contenido.impresion.hoja}
                          variant="primary"
                          small={false}
                        />
                      ) : null}
                      {onElaborado ? null : (
                        <button
                          type="button"
                          onClick={() => {
                            elaboradaRef.current = null;
                            cerrar();
                            router.push(`/partidas/${contenido.partidaId}`);
                          }}
                          className="btn btn-secondary"
                        >
                          Ver lote
                        </button>
                      )}
                      <button type="button" onClick={cerrar} className="btn btn-secondary">
                        Cerrar
                      </button>
                    </div>
                  </>
                ) : contenido.status === "error" ? (
                  <>
                    <div role="alert" className="alert alert-danger">
                      <CircleAlert aria-hidden />
                      <p>{contenido.message}</p>
                    </div>
                    <div className="flex justify-end">{cancelar}</div>
                  </>
                ) : (
                  <ElaborarLoteForm
                    inicial={contenido.inicial}
                    extraActions={cancelar}
                    onElaborado={async (nuevaPartidaId, message) => {
                      const apertura = aperturaRef.current;
                      elaboradaRef.current = nuevaPartidaId;
                      const impresion = await opcionesEtiquetaLoteAction();
                      if (aperturaRef.current !== apertura) return;
                      setContenido({ status: "elaborado", partidaId: nuevaPartidaId, message, impresion });
                    }}
                  />
                )}
              </div>
            </dialog>,
            document.body,
          )
        : null}
    </>
  );
}
