"use client";

import { TriangleAlert } from "lucide-react";
import { NumeroInput } from "@/shared/ui/numero-input";
import { formatNumero } from "@/shared/format/cantidad";
import type { LineaPantalla } from "@/modules/preparaciones/application/datos-confirmacion";
import { unidadDePesada } from "@/modules/preparaciones/domain/pesada-real";
import { cantidadRealParaServidor, type PesadaDeLinea } from "../linea-pantalla.utils";

export function PesadaReal({
  linea,
  pesada,
  valor,
  tolerancia,
  onChange,
}: {
  linea: LineaPantalla;
  pesada: PesadaDeLinea;
  valor: string;
  tolerancia: string;
  onChange: (valor: string) => void;
}) {
  const campoId = `cantidadReal_${linea.id}`;
  const evaluacion = pesada.evaluacion;
  const unidadPesada = unidadDePesada(linea.unidad, linea.unidadStock);
  const esMasa = unidadPesada.tipoMagnitud === "MASA";
  const simboloDisplay = esMasa ? "mg" : linea.unidadSimbolo;
  return (
    <div className="flex flex-col gap-2">
      <div className="field max-w-xs">
        <label htmlFor={campoId} className="field-label">
          Pesada real ({simboloDisplay})
        </label>
        <NumeroInput
          id={campoId}
          required
          value={valor}
          onValueChange={(valor) => onChange(valor)}
          aria-describedby={`${campoId}_ayuda`}
          className="input font-mono"
        />
        <input type="hidden" name={campoId} value={cantidadRealParaServidor(valor, unidadPesada)} />
        <p id={`${campoId}_ayuda`} className="field-help">
          Esperada {formatNumero(pesada.esperada.toString())} {simboloDisplay}
          {evaluacion ? ` · desvío ${evaluacion.desvioPorcentaje.greaterThan(0) ? "+" : ""}${formatNumero(evaluacion.desvioPorcentaje.toString())} %` : null}
          {` · tolerancia ±${formatNumero(tolerancia)} %`}
        </p>
      </div>
      {evaluacion?.fueraDeTolerancia ? (
        <div role="alert" className="alert alert-warn">
          <TriangleAlert aria-hidden />
          <p>La pesada está fuera de la tolerancia: volvé a pesar o pedí la co-firma del Director Técnico al final del formulario.</p>
        </div>
      ) : null}
    </div>
  );
}
