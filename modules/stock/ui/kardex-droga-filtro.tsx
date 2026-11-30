"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { Combobox } from "@/shared/ui/combobox";
import { hrefConParam } from "@/shared/ui/href-con-param";
import { buscarDrogasStockAction } from "./buscar-drogas-stock-action";

export interface KardexDrogaFiltroProps {
  href: string;
  seleccion: { id: string; nombre: string } | null;
}

export function KardexDrogaFiltro({ href, seleccion }: KardexDrogaFiltroProps) {
  const router = useRouter();

  const search = useCallback(async (q: string) => {
    const drogas = await buscarDrogasStockAction(q);
    return drogas.map((d) => ({ value: d.drogaId, label: d.drogaNombre, description: d.disponible, sinonimo: d.sinonimo }));
  }, []);

  return (
    <Combobox
      id="kardex-droga"
      label="Droga"
      hideLabel
      placeholder="Filtrar por insumo"
      search={search}
      value={seleccion ? { value: seleccion.id, label: seleccion.nombre } : null}
      onChange={(option) => router.push(hrefConParam(href, "drogaId", option?.value ?? ""), { scroll: false })}
    />
  );
}
