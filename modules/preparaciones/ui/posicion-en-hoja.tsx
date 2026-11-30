"use client";

/**
 * Cell picker for sheet printing (openspec/specs/hoja-etiquetas/spec.md R8, R9): positions mirror
 * `posicionCelda` so the preview matches the PDF, and the parent keeps `celda` valid via `conservarCelda`.
 */
import { useRef, type KeyboardEvent } from "react";
import { celdaValida, conservarCelda, formatearCelda, grillaHoja, posicionCelda, resumenGrilla } from "@/modules/etiqueta-tamanos/domain/etiqueta-hoja";
import type { Celda, HojaEtiqueta } from "@/modules/etiqueta-tamanos/domain/etiqueta-hoja";
import type { TamanoEtiqueta } from "@/modules/etiqueta-tamanos/domain/etiqueta-tamano";

const MOVIMIENTOS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowRight: [1, 0],
  ArrowLeft: [-1, 0],
  ArrowDown: [0, 1],
  ArrowUp: [0, -1],
};

export interface PosicionEnHojaProps {
  hoja: HojaEtiqueta;
  tamano: TamanoEtiqueta;
  celda: Celda;
  onChange: (celda: Celda) => void;
  etiqueta?: string;
  compacto?: boolean;
  colorFondo?: string | null;
}

function anchoDelDibujo(hoja: HojaEtiqueta, compacto: boolean): string {
  const apaisada = hoja.anchoMm >= hoja.altoMm;
  if (compacto) return apaisada ? "11rem" : "8rem";
  return apaisada ? "20rem" : "14rem";
}

export function PosicionEnHoja({ hoja, tamano, celda, onChange, etiqueta = "Posición en la hoja", compacto = false, colorFondo }: PosicionEnHojaProps) {
  const grillaRef = useRef<HTMLDivElement>(null);
  const grilla = grillaHoja(hoja, tamano);
  const elegida = conservarCelda(grilla, celda);

  if (grilla.columnas < 1 || grilla.filas < 1) return null;

  const porcentaje = (mm: number, total: number) => `${(mm / total) * 100}%`;

  function elegir(nueva: Celda, enfocar: boolean) {
    if (!celdaValida(grilla, nueva)) return;
    onChange(nueva);
    if (enfocar) grillaRef.current?.querySelector<HTMLElement>(`[data-celda="${nueva.columna}-${nueva.fila}"]`)?.focus();
  }

  function alPresionarTecla(evento: KeyboardEvent<HTMLDivElement>) {
    const movimiento = MOVIMIENTOS[evento.key];
    if (!movimiento) return;
    evento.preventDefault();
    const columna = Math.min(Math.max(elegida.columna + movimiento[0], 1), grilla.columnas);
    const fila = Math.min(Math.max(elegida.fila + movimiento[1], 1), grilla.filas);
    elegir({ columna, fila }, true);
  }

  const celdas: Celda[] = [];
  for (let fila = 1; fila <= grilla.filas; fila++) for (let columna = 1; columna <= grilla.columnas; columna++) celdas.push({ columna, fila });

  return (
    <div className="flex flex-col gap-2">
      <div
        className="relative w-full border border-zinc-300 bg-white shadow-sm dark:border-zinc-600 dark:bg-zinc-950"
        style={{ aspectRatio: `${hoja.anchoMm} / ${hoja.altoMm}`, maxWidth: anchoDelDibujo(hoja, compacto) }}
      >
        <div
          ref={grillaRef}
          role="radiogroup"
          aria-label={etiqueta}
          onKeyDown={alPresionarTecla}
          className="absolute inset-0"
        >
          {celdas.map((c) => {
            const marcada = c.columna === elegida.columna && c.fila === elegida.fila;
            const tieneFondo = marcada && !!colorFondo;
            const { xMm, yMm } = posicionCelda(hoja, tamano, c);
            const lugar = {
              left: porcentaje(xMm, hoja.anchoMm),
              top: porcentaje(yMm, hoja.altoMm),
              width: porcentaje(tamano.anchoMm, hoja.anchoMm),
              height: porcentaje(tamano.altoMm, hoja.altoMm),
            };
            return (
              <button
                key={`${c.columna}-${c.fila}`}
                type="button"
                role="radio"
                aria-checked={marcada}
                aria-label={formatearCelda(c)}
                data-celda={`${c.columna}-${c.fila}`}
                tabIndex={marcada ? 0 : -1}
                onClick={() => elegir(c, false)}
                style={tieneFondo ? { ...lugar, backgroundColor: colorFondo, borderColor: colorFondo } : lugar}
                className={`absolute min-h-0 min-w-0 border p-0 outline-offset-1 ${
                  marcada
                    ? tieneFondo
                      ? "ring-2 ring-zinc-800/60 shadow-xs"
                      : "border-primary bg-primary"
                    : "border-zinc-300 bg-white hover:bg-emerald-50 dark:border-zinc-600 dark:bg-zinc-950 dark:hover:bg-zinc-800"
                }`}
              />
            );
          })}
        </div>
      </div>
      <p className="text-xs text-zinc-500">{resumenGrilla(grilla)}</p>
      <p className="text-sm font-medium" aria-live="polite">
        {formatearCelda(elegida)}
      </p>
    </div>
  );
}
