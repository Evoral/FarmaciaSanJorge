"use client";

/**
 * List-search autocomplete that only filters the list (Enter, last row, or
 * suggestion); records open from the list itself.
 */
import { ListFilter } from "lucide-react";
import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { Combobox } from "./combobox";
import { hrefConParam } from "./href-con-param";

export interface SugerenciaNavegable {
  id: string;
  label: string;
  description?: string;
  /** Matched synonym (openspec/specs/sinonimos-droga/spec.md) shown as a muted hint. */
  sinonimo?: string | null;
}

export interface BuscadorNavegableProps {
  id: string;
  label: string;
  placeholder: string;
  buscar: (busqueda: string) => Promise<SugerenciaNavegable[]>;
  listaHref: string;
  param?: string;
  busquedaActual?: string;
  textoVerTodos: string;
}

export function BuscadorNavegable({ id, label, placeholder, buscar, listaHref, param = "q", busquedaActual, textoVerTodos }: BuscadorNavegableProps) {
  const router = useRouter();

  const search = useCallback(
    async (q: string) => {
      const items = await buscar(q);
      return items.map((item) => ({ value: item.id, label: item.label, description: item.description, sinonimo: item.sinonimo }));
    },
    [buscar],
  );

  return (
    <Combobox
      id={id}
      label={label}
      hideLabel
      placeholder={placeholder}
      search={search}
      enterRunsAction
      value={busquedaActual ? { value: "", label: busquedaActual } : null}
      onChange={(option) => {
        if (!option && busquedaActual) router.push(hrefConParam(listaHref, param, ""), { scroll: false });
      }}
      actionOption={{
        label: (q) => (q ? `Filtrar la lista por “${q}”` : textoVerTodos),
        onSelect: (q) => router.push(hrefConParam(listaHref, param, q), { scroll: false }),
        icon: <ListFilter className="size-4 flex-none" aria-hidden />,
      }}
    />
  );
}
