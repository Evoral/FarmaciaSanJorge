"use client";

/**
 * Expandable `<tbody>` row (`celdas` + `detalle` are server-rendered; only
 * open/closed state is client-side). `colSpan` includes the toggle column.
 */
import { useState, type MouseEvent, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";

export interface FilaDesplegableProps {
  id: string;
  celdas: ReactNode;
  detalle: ReactNode;
  colSpan: number;
  etiqueta: string;
}

export function idDetalleFila(id: string): string {
  return `fila-detalle-${id}`;
}

export function FilaDesplegable({ id, celdas, detalle, colSpan, etiqueta }: FilaDesplegableProps) {
  const [abierto, setAbierto] = useState(false);
  const detalleId = idDetalleFila(id);

  function alternarDesdeFila(event: MouseEvent<HTMLTableRowElement>) {
    const target = event.target;
    if (target instanceof Element) {
      const interactivo = target.closest("a, button, input");
      // The toggle button is the one interactive element that must still toggle (its click bubbles up to this handler).
      if (interactivo && !interactivo.hasAttribute("data-fila-toggle")) return;
    }
    setAbierto((actual) => !actual);
  }

  return (
    <>
      <tr className={`cursor-pointer align-top ${abierto ? "bg-zinc-50" : ""}`} onClick={alternarDesdeFila}>
        <td className="w-8 px-3 py-2">
          <button
            type="button"
            data-fila-toggle=""
            aria-expanded={abierto}
            aria-controls={detalleId}
            aria-label={`${abierto ? "Ocultar" : "Ver"} detalle de ${etiqueta}`}
            className="inline-flex size-6 items-center justify-center rounded text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
          >
            <ChevronRight aria-hidden className={`size-4 transition-transform duration-(--duration-base) ease-(--ease-out-expo) ${abierto ? "rotate-90" : ""}`} />
          </button>
        </td>
        {celdas}
      </tr>
      {abierto ? (
        <tr id={detalleId}>
          <td colSpan={colSpan} className="border-t border-zinc-100 bg-zinc-50 px-4 py-4 sm:px-5">
            {detalle}
          </td>
        </tr>
      ) : null}
    </>
  );
}
