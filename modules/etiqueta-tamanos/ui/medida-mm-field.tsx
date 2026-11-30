"use client";

/** Input stays uncontrolled so form values are preserved on error; local state only drives the cm preview. */
import { useState } from "react";
import { Decimal } from "decimal.js";
import { interpretarNumero } from "@/shared/decimal/numero-ingresado";
import { NumeroInput } from "@/shared/ui/numero-input";

export interface MedidaMmFieldProps {
  id: string;
  name: string;
  label: string;
  defaultValue: string;
  disabled: boolean;
}

export function equivalenteEnCm(texto: string): string | null {
  const numero = interpretarNumero(texto);
  if (!numero.ok) return null;
  return `${new Decimal(numero.valor).div(10).toString().replace(".", ",")} cm`;
}

export function MedidaMmField({ id, name, label, defaultValue, disabled }: MedidaMmFieldProps) {
  const [valor, setValor] = useState(defaultValue);
  const cm = equivalenteEnCm(valor);

  return (
    <div className="field">
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <NumeroInput
        id={id}
        name={name}
        defaultValue={defaultValue}
        onValueChange={(valor) => setValor(valor)}
        required
        disabled={disabled}
        aria-describedby={`${id}-cm`}
        className="input font-mono"
      />
      <p id={`${id}-cm`} className="field-help font-mono tabular-nums" aria-live="polite">
        {cm ? `= ${cm}` : " "}
      </p>
    </div>
  );
}
