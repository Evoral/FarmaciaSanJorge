"use client";

/** Filters for "Listas importadas" (openspec/specs/costos-proveedor/spec.md R39); `FilterDrawer` avoids squeezing two date inputs at 375px. */
import { useCallback, useState } from "react";
import Link from "next/link";
import { Combobox, type ComboboxOption } from "@/shared/ui/combobox";
import { DateRangeField } from "@/shared/ui/date-range-field";
import { FilterDrawer } from "@/shared/ui/filter-drawer";
import { FilterForm } from "@/shared/ui/filter-form";
import { buscarProveedoresCatalogoAction } from "@/modules/proveedores/ui/buscar-proveedores-catalogo-action";

export interface ListasFiltrosProps {
  proveedor: { id: string; razonSocial: string } | null;
  fechaDesde: string;
  fechaHasta: string;
  hayFiltros: boolean;
}

export function ListasFiltros({ proveedor, fechaDesde, fechaHasta, hayFiltros }: ListasFiltrosProps) {
  const [proveedorOpcion, setProveedorOpcion] = useState<ComboboxOption | null>(proveedor ? { value: proveedor.id, label: proveedor.razonSocial } : null);

  const buscarProveedores = useCallback(async (consulta: string): Promise<readonly ComboboxOption[]> => {
    const proveedores = await buscarProveedoresCatalogoAction(consulta);
    return proveedores.map((p) => ({ value: p.id, label: p.label, description: p.description }));
  }, []);

  return (
    <div className="filter-bar items-end @container">
      <FilterForm className="flex min-w-0 flex-1 flex-wrap items-end gap-3" aria-label="Filtros de listas importadas" hasActiveFilters={false}>
        <div className="min-w-0 flex-[1_1_14rem] @3xl:w-72 @3xl:flex-none">
          <Combobox
            id="filtro-proveedor-listas"
            label="Proveedor"
            hideLabel
            placeholder="Filtrar por proveedor"
            name="proveedor"
            search={buscarProveedores}
            value={proveedorOpcion}
            onChange={setProveedorOpcion}
          />
        </div>
        <FilterDrawer activeCount={fechaDesde || fechaHasta ? 1 : 0}>
          <DateRangeField id="filtro-fecha-lista" label="Fecha de la lista" desdeName="desde" hastaName="hasta" desdeDefault={fechaDesde} hastaDefault={fechaHasta} />
        </FilterDrawer>
      </FilterForm>
      {hayFiltros ? (
        <Link href="/costos-proveedor/listas" scroll={false} className="btn btn-ghost btn-sm">
          Limpiar
        </Link>
      ) : null}
    </div>
  );
}
