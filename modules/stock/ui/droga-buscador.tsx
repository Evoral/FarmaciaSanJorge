"use client";

import { Search } from "lucide-react";
import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { Combobox } from "@/shared/ui/combobox";
import { hrefConParam } from "@/shared/ui/href-con-param";
import { buscarDrogasStockAction } from "./buscar-drogas-stock-action";

export interface DrogaBuscadorDestino {
  href: string;
  param: string;
}

export interface DrogaBuscadorProps {
  id: string;
  label: string;
  hideLabel?: boolean;
  placeholder: string;
  alBuscar: DrogaBuscadorDestino & { texto: string; textoSinBusqueda: string };
  busquedaActual?: string;
}

function destino(base: DrogaBuscadorDestino, valor: string): string {
  return hrefConParam(base.href, base.param, valor);
}

export function DrogaBuscador({ id, label, hideLabel, placeholder, alBuscar, busquedaActual }: DrogaBuscadorProps) {
  const router = useRouter();
  const search = useCallback(async (q: string) => {
    const items = await buscarDrogasStockAction(q);
    return items.map((item) => ({ value: item.drogaId, label: item.drogaNombre, description: item.disponible, sinonimo: item.sinonimo }));
  }, []);

  return (
    <Combobox
      id={id}
      label={label}
      hideLabel={hideLabel}
      placeholder={placeholder}
      search={search}
      enterRunsAction
      value={busquedaActual ? { value: "", label: busquedaActual } : null}
      onChange={(option) => {
        if (!option && busquedaActual) router.push(destino(alBuscar, ""), { scroll: false });
      }}
      actionOption={{
        label: (q) => (q ? alBuscar.texto.replace("{q}", q) : alBuscar.textoSinBusqueda),
        onSelect: (q) => router.push(destino(alBuscar, q), { scroll: false }),
        icon: <Search className="size-4 flex-none" aria-hidden />,
      }}
    />
  );
}
