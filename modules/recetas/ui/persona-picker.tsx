"use client";

import { UserPlus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Combobox, type ComboboxOption } from "@/shared/ui/combobox";

export interface PersonaPickerProps {
  id: string;
  label: string;
  entidad: string;
  placeholder: string;
  search: (query: string) => Promise<readonly ComboboxOption[]>;
  selectedId: string;
  selectedLabel: string;
  onSelect: (id: string, label: string) => void;
  disabled?: boolean;
  renderCrear: (args: { prefill: string; cerrar: () => void }) => ReactNode;
}

export function PersonaPicker({ id, label, entidad, placeholder, search, selectedId, selectedLabel, onSelect, disabled, renderCrear }: PersonaPickerProps) {
  // `n` remounts the create form so each "Crear ..." starts with its own prefill.
  const [crear, setCrear] = useState<{ prefill: string; n: number } | null>(null);
  const abrirCrear = (prefill: string) => setCrear((actual) => ({ prefill, n: (actual?.n ?? 0) + 1 }));

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Combobox
        id={id}
        label={label}
        placeholder={placeholder}
        search={search}
        value={selectedId ? { value: selectedId, label: selectedLabel } : null}
        onChange={(option) => {
          onSelect(option?.value ?? "", option?.label ?? "");
          if (option) setCrear(null);
        }}
        disabled={disabled}
        actionOption={{ label: (q) => (q ? `Crear ${entidad} “${q}”` : `Crear ${entidad} nuevo`), onSelect: abrirCrear }}
      />
      {crear ? (
        <fieldset key={crear.n} className="subpanel" disabled={disabled}>
          <legend className="sr-only">Crear {entidad}</legend>
          {renderCrear({ prefill: crear.prefill, cerrar: () => setCrear(null) })}
        </fieldset>
      ) : !selectedId && !disabled ? (
        <button type="button" className="link-button" onClick={() => abrirCrear("")}>
          <UserPlus className="size-3.5" aria-hidden />
          ¿No está? Crear {entidad} nuevo
        </button>
      ) : null}
    </div>
  );
}

export function separarPrefill(prefill: string): { apellido: string; numero: string } {
  const limpio = prefill.trim();
  return /^\d[\d.\s-]*$/.test(limpio) ? { apellido: "", numero: limpio.replace(/\D/g, "") } : { apellido: limpio, numero: "" };
}
