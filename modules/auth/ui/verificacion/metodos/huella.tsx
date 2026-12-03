"use client";

import { useEffect, useId, useRef } from "react";
import { CodigoLectorInput } from "@/shared/ui/codigo-lector-input";
import { HUELLA_LONGITUD_MAXIMA } from "../../../domain/verificacion/metodos/huella";
import type { CampoDeFormularioProps, CampoDeMetodoProps } from "../registro";

export function CampoHuella({ valor, onChange }: CampoDeMetodoProps) {
  const huellaRef = useRef<HTMLInputElement>(null);
  const huellaId = useId();

  useEffect(() => {
    huellaRef.current?.focus();
  }, []);

  return (
    <div className="field">
      <label htmlFor={huellaId} className="field-label">
        Huella
      </label>
      <CodigoLectorInput
        ref={huellaRef}
        id={huellaId}
        value={valor}
        onChange={(event) => onChange(event.target.value)}
        maxLength={HUELLA_LONGITUD_MAXIMA}
        required
      />
    </div>
  );
}

export function CampoHuellaDeFormulario({ id, name, ariaInvalid }: CampoDeFormularioProps) {
  return <CodigoLectorInput id={id} name={name} maxLength={HUELLA_LONGITUD_MAXIMA} aria-invalid={ariaInvalid || undefined} required />;
}
