"use client";

import { useEffect, useId, useRef } from "react";
import { CodigoLectorInput } from "@/shared/ui/codigo-lector-input";
import { HUELLA_LONGITUD_MAXIMA } from "../../../domain/verificacion/metodos/huella";
import type { CampoDeMetodoProps } from "../registro";

export function CampoHuella({
  valor,
  onChange,
  id,
  name,
  ariaInvalid,
  autoFocus = true,
  etiqueta = "Huella",
}: CampoDeMetodoProps) {
  const huellaRef = useRef<HTMLInputElement>(null);
  const generatedId = useId();
  const inputId = id ?? generatedId;

  useEffect(() => {
    if (autoFocus) huellaRef.current?.focus();
  }, [autoFocus]);

  return (
    <div className="field">
      <label htmlFor={inputId} className="field-label">
        {etiqueta}
      </label>
      <CodigoLectorInput
        ref={huellaRef}
        id={inputId}
        name={name}
        value={valor}
        onChange={(event) => onChange?.(event.target.value)}
        maxLength={HUELLA_LONGITUD_MAXIMA}
        aria-invalid={ariaInvalid ? true : undefined}
        required
      />
    </div>
  );
}
