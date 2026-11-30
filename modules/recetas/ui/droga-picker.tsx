"use client";

/** Droga autocomplete (`recetas.crear`); preserves chosen `drogaAliasId` with canonical name hint (openspec/specs/sinonimos-droga/spec.md). */
import { useCallback, useRef } from "react";
import { buscarDrogasParaRecetaAction } from "./actions";
import { Combobox } from "@/shared/ui/combobox";
import type { DrogaOpcion } from "@/modules/recetas/application/list-drogas-para-receta";

export interface DrogaElegida {
  drogaId: string;
  nombre: string;
  unidadBaseId: string;
  unidadBaseSimbolo: string;
  seDosificaEnUi: boolean;
  drogaAliasId: string | null;
  sinonimo: string | null;
}

export interface DrogaPickerProps {
  label: string;
  selectedId: string;
  selectedLabel: string;
  selectedSinonimo?: string | null;
  selectedSinonimoId?: string | null;
  onSelect: (droga: DrogaElegida | null) => void;
  disabled?: boolean;
}

function valorOpcion(d: Pick<DrogaOpcion, "id" | "sinonimoId">): string {
  return d.sinonimoId ? `${d.id}|${d.sinonimoId}` : d.id;
}

export function DrogaPicker({ label, selectedId, selectedLabel, selectedSinonimo, selectedSinonimoId, onSelect, disabled }: DrogaPickerProps) {
  const resultados = useRef(new Map<string, DrogaOpcion>());

  const search = useCallback(async (q: string) => {
    const formData = new FormData();
    formData.set("q", q);
    const result = await buscarDrogasParaRecetaAction({ status: "idle", items: [] }, formData);
    if (result.status === "error") throw new Error(result.message ?? "No se pudo buscar drogas.");
    // Key by droga|sinonimoId so a droga can appear both by name and by synonym.
    resultados.current = new Map(result.items.map((d) => [valorOpcion(d), d]));
    return result.items.map((d) => ({ value: valorOpcion(d), label: d.nombre, description: d.unidadBaseSimbolo, sinonimo: d.sinonimo }));
  }, []);

  return (
    <Combobox
      label={label}
      visibleLabel="Droga"
      placeholder="Buscar droga"
      size="sm"
      search={search}
      value={
        selectedId
          ? { value: valorOpcion({ id: selectedId, sinonimoId: selectedSinonimoId ?? null }), label: selectedLabel, sinonimo: selectedSinonimo ?? null }
          : null
      }
      onChange={(option) => {
        if (!option) {
          onSelect(null);
          return;
        }
        const droga = resultados.current.get(option.value);
        if (!droga) return;
        onSelect({
          drogaId: droga.id,
          nombre: droga.nombre,
          unidadBaseId: droga.unidadBaseId,
          unidadBaseSimbolo: droga.unidadBaseSimbolo,
          seDosificaEnUi: droga.seDosificaEnUi,
          drogaAliasId: droga.sinonimoId,
          sinonimo: droga.sinonimo,
        });
      }}
      disabled={disabled}
    />
  );
}
