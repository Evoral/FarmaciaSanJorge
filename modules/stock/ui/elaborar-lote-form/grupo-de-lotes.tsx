"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { NumeroInput } from "@/shared/ui/numero-input";
import { FIELD_ERROR_EVENT, type FieldErrorEventDetail } from "@/shared/ui/field-errors";
import { dec } from "@/shared/decimal";
import { formatNumero } from "@/shared/format/cantidad";
import { formatPotencia } from "@/shared/format/potencia";
import { formatVencimientoLote } from "@/shared/format/fecha";
import {
  aUnidadBase,
  aUnidadDeFormulario,
  simboloEnFormulario,
} from "../../domain/elaboracion-lote";
import type { PartidaElegibleParaElaborar } from "../../application/datos-para-elaborar";
import { cantidadValida, textoEnFormulario } from "./elaborar-lote.utils";

export function GrupoDeLotes({
  nombre,
  simbolo,
  porFormula,
  onQuitar,
  partidas,
  cantidades,
  enfocar,
  onCantidad,
}: {
  nombre: string;
  simbolo: string;
  /** The fórmula's quantity per its cantidad de referencia, shown as a reminder. */
  porFormula: string | null;
  /** Removes a droga the user added; `null` for the ones the tipo consumes. */
  onQuitar: (() => void) | null;
  partidas: readonly PartidaElegibleParaElaborar[];
  cantidades: Record<string, string>;
  /** A partida to focus once (opened from its "Diluir"). */
  enfocar: { current: string | null };
  onCantidad: (partidaId: string, valor: string) => void;
}) {
  return (
    <section className="rounded-md border border-zinc-200" aria-label={`Lotes de ${nombre}`}>
      <div className="flex items-center justify-between gap-2 border-b border-zinc-100 px-3 py-1">
        <h3 className="py-1 text-[0.8125rem] font-semibold text-zinc-900">
          {nombre}
          {porFormula ? <span className="ml-2 font-normal text-zinc-500">({textoEnFormulario(porFormula, simbolo)} por fórmula)</span> : null}
        </h3>
        {onQuitar ? (
          <button type="button" onClick={onQuitar} aria-label={`Quitar ${nombre}`} className="btn btn-ghost btn-sm btn-icon">
            <X className="size-4" aria-hidden />
          </button>
        ) : null}
      </div>
      {partidas.length === 0 ? (
        <p className="px-3 py-2 text-xs text-zinc-500">Sin lotes disponibles: no tiene saldo libre sin vencer.</p>
      ) : (
        // Scrolls inside the section: at 375px the dialog leaves ~300px and the "Usar" input alone needs 136px.
        <div className="overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col" className="px-3 py-1.5">
                Lote
              </th>
              <th scope="col" className="hidden px-3 py-1.5 sm:table-cell">
                Vence
              </th>
              <th scope="col" className="px-3 py-1.5 text-right">
                Disponible
              </th>
              <th scope="col" className="px-3 py-1.5 text-right">
                Usar ({simboloEnFormulario(simbolo)})
              </th>
            </tr>
          </thead>
          <tbody>
            {partidas.map((p) => {
              const id = `cantidad_${p.id}`;
              return (
                <tr key={p.id}>
                  <td className="px-3 py-1.5">
                    <label htmlFor={id} className="font-mono font-semibold">
                      {p.lote}
                    </label>
                    <span className="block text-xs text-zinc-500">
                      {p.actividadDeclarada !== null
                        ? `${formatNumero(p.actividadDeclarada, 6)} U.I./g`
                        : p.potenciaDeclarada !== null
                          ? formatPotencia(p.potenciaDeclarada)
                          : formatPotencia(null)}
                      {p.fechaApertura ? " · abierta" : ""}
                    </span>
                  </td>
                  <td className="hidden whitespace-nowrap px-3 py-1.5 tabular-nums sm:table-cell">
                    {p.fechaVencimiento ? formatVencimientoLote(p.fechaVencimiento) : "No vence"}
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono tabular-nums">
                    {textoEnFormulario(p.cantidadDisponible, p.unidadBaseSimbolo)}
                    <EnGramos valor={aUnidadDeFormulario(p.cantidadDisponible, p.unidadBaseSimbolo).toFixed()} simbolo={p.unidadBaseSimbolo} />
                  </td>
                  <td className="px-3 py-1.5 text-right align-top">
                    <CantidadEnFormulario
                      id={id}
                      name={id}
                      simbolo={p.unidadBaseSimbolo}
                      valor={cantidades[p.id] ?? ""}
                      onChange={(valor) => onCantidad(p.id, valor)}
                      enfocar={enfocar.current === p.id ? () => (enfocar.current = null) : undefined}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      )}
    </section>
  );
}

export function enGramos(valorFormulario: string | null, simbolo: string): string | null {
  if (!valorFormulario || simboloEnFormulario(simbolo) !== "mg") return null;
  return `= ${formatNumero(dec(valorFormulario).dividedBy(1000))} g`;
}

export function EnGramos({ valor, simbolo }: { valor: string | null; simbolo: string }) {
  const texto = enGramos(valor, simbolo);
  return texto ? <span className="block text-xs font-normal text-zinc-500">{texto}</span> : null;
}

/**
 * A quantity typed in the form's unit (mg for a mass), its grams in grey below, submitted in the droga's unidad base
 * through a hidden input named `name`. A server error on that name marks the visible input (FIELD_ERROR_EVENT, same
 * contract as shared/ui/date-input.tsx); `pendiente` keeps it red while it is still to be filled.
 */
export function CantidadEnFormulario({
  id,
  name,
  simbolo,
  valor,
  onChange,
  required = false,
  pendiente = false,
  enfocar,
}: {
  id: string;
  name: string;
  /** The droga's unidad base. */
  simbolo: string;
  /** As typed, in the form's unit. */
  valor: string;
  onChange: (valor: string) => void;
  required?: boolean;
  pendiente?: boolean;
  /** Focus this input once mounted (a partida's "Diluir"); called when it does. */
  enfocar?: () => void;
}) {
  const hiddenRef = useRef<HTMLInputElement>(null);
  const visibleRef = useRef<HTMLInputElement>(null);
  const [errorDelServidor, setErrorDelServidor] = useState(false);

  useEffect(() => {
    const hidden = hiddenRef.current;
    if (!hidden) return;
    function onFieldError(event: Event) {
      const detail = (event as CustomEvent<FieldErrorEventDetail>).detail;
      event.preventDefault();
      detail.focusTarget = visibleRef.current;
      setErrorDelServidor(detail.invalid);
    }
    hidden.addEventListener(FIELD_ERROR_EVENT, onFieldError);
    return () => hidden.removeEventListener(FIELD_ERROR_EVENT, onFieldError);
  }, []);

  useEffect(() => {
    if (!enfocar) return;
    visibleRef.current?.focus();
    enfocar();
  }, [enfocar]);

  const valido = cantidadValida(valor);
  return (
    <>
      <NumeroInput
        id={id}
        ref={visibleRef}
        value={valor}
        onValueChange={(valor) => {
          setErrorDelServidor(false);
          onChange(valor);
        }}
        required={required}
        aria-invalid={errorDelServidor || pendiente || undefined}
        className="input w-28 text-right font-mono"
      />
      {/* An unreadable value goes as typed: the command refuses it on this field. */}
      <input ref={hiddenRef} type="hidden" name={name} value={valido ? aUnidadBase(valido, simbolo).toFixed() : valor} />
      <EnGramos valor={valido} simbolo={simbolo} />
    </>
  );
}
