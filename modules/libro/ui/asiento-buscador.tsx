"use client";

import { ListFilter } from "lucide-react";
import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { Combobox } from "@/shared/ui/combobox";
import { hrefConParam } from "@/shared/ui/href-con-param";
import { formatFechaIso } from "@/shared/format/fecha";
import { buscarAsientosRecetarioAction } from "./buscar-asientos-action";

export interface AsientoBuscadorProps {
  listaHref: string;
  busquedaActual?: string;
}

export function AsientoBuscador({ listaHref, busquedaActual }: AsientoBuscadorProps) {
  const router = useRouter();

  const search = useCallback(async (q: string) => {
    const items = await buscarAsientosRecetarioAction(q);
    return items.map((item) => ({
      value: item.id,
      label: `${item.pacienteTexto} · ${item.medicoTexto}`,
      filtro: item.pacienteTexto,
      description: `Nº ${item.numeroCorrelativo} · ${formatFechaIso(item.fechaAsiento)}`,
    }));
  }, []);

  return (
    <Combobox
      id="texto-buscar"
      label="Buscar por paciente o médico"
      hideLabel
      placeholder="Buscar por paciente o médico"
      search={search}
      enterRunsAction
      value={busquedaActual ? { value: "", label: busquedaActual } : null}
      onChange={(option) => {
        if (!option && busquedaActual) router.push(hrefConParam(listaHref, "texto", ""), { scroll: false });
      }}
      actionOption={{
        label: (q) => (q ? `Filtrar la lista por “${q}”` : "Ver todos los asientos"),
        onSelect: (q) => router.push(hrefConParam(listaHref, "texto", q), { scroll: false }),
        icon: <ListFilter className="size-4 flex-none" aria-hidden />,
      }}
    />
  );
}
