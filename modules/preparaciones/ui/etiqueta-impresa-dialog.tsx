"use client";

import { useEffect, useId, useRef } from "react";
import Link from "next/link";
import { CircleCheck } from "lucide-react";
import { HREF_EN_CURSO } from "../domain/toma";
import { CLASE_DIALOG, useCierrePorFondo } from "./imprimir-etiqueta-dialog";

const DESTINOS = [
  { href: "/preparaciones?estado=CONFIRMADA", label: "Confirmadas" },
  { href: "/preparaciones?estado=PENDIENTE", label: "Pendientes" },
  { href: HREF_EN_CURSO, label: "En curso" },
] as const;

/** Opens each time `apertura` grows: the next step after printing from the preparación screen (hoja-etiquetas R17). */
export function EtiquetaImpresaDialog({ apertura }: { apertura: number }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cierrePorFondo = useCierrePorFondo(dialogRef);
  const tituloId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (apertura > 0 && dialog && !dialog.open) dialog.showModal();
  }, [apertura]);

  return (
    <dialog ref={dialogRef} aria-labelledby={tituloId} {...cierrePorFondo} className={`${CLASE_DIALOG} max-w-md`}>
      <div className="p-5">
        <h2 id={tituloId} className="mb-1 flex items-center gap-2 text-lg font-semibold">
          <CircleCheck className="size-5 text-emerald-600" aria-hidden />
          Etiqueta enviada a imprimir
        </h2>
        <p className="mb-4 text-[0.8125rem] text-zinc-500">¿A dónde querés ir?</p>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={() => dialogRef.current?.close()} className="btn btn-secondary btn-sm">
            Quedarme acá
          </button>
          {DESTINOS.map((destino) => (
            <Link key={destino.href} href={destino.href} className="btn btn-primary btn-sm">
              {destino.label}
            </Link>
          ))}
        </div>
      </div>
    </dialog>
  );
}
