"use client";

/**
 * List filter over a preloaded option set; picking an option sets `param` in
 * the URL and drops `page` and `resetParams`.
 */
import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { Combobox, filtrarOpciones } from "./combobox";
import type { ComboboxOption } from "./combobox";
import { hrefConParam } from "./href-con-param";

export interface FiltroOpcionesProps {
  id: string;
  label: string;
  placeholder: string;
  opciones: readonly ComboboxOption[];
  param: string;
  href: string;
  valor?: string;
  visibleLabel?: boolean;
  resetParams?: readonly string[];
}

export function FiltroOpciones({ id, label, placeholder, opciones, param, href, valor, visibleLabel = false, resetParams = [] }: FiltroOpcionesProps) {
  const router = useRouter();
  const search = useMemo(() => filtrarOpciones(opciones, 50), [opciones]);
  const seleccion = valor ? (opciones.find((o) => o.value === valor) ?? null) : null;

  return (
    <Combobox
      id={id}
      label={label}
      hideLabel={!visibleLabel}
      placeholder={placeholder}
      search={search}
      value={seleccion}
      onChange={(option) => {
        let destino = hrefConParam(href, param, option?.value ?? "");
        for (const extra of resetParams) destino = hrefConParam(destino, extra, "");
        router.push(destino, { scroll: false });
      }}
    />
  );
}
