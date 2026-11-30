import type { ComboboxOption } from "@/shared/ui/combobox";
import { formatearRepartidorOpcion } from "../domain/repartidor";
import type { RepartidorOpcion } from "../domain/repartidor";
import { buscarRepartidoresAction } from "./buscar-repartidores-action";

export function repartidorAOpcion(repartidor: RepartidorOpcion): ComboboxOption {
  return { value: repartidor.id, label: formatearRepartidorOpcion(repartidor) };
}

export function buscarRepartidoresParaCombobox(soloActivos: boolean): (query: string) => Promise<readonly ComboboxOption[]> {
  return async (query) => {
    const result = await buscarRepartidoresAction(query, soloActivos);
    if (result.status === "error") throw new Error(result.message);
    return result.repartidores.map(repartidorAOpcion);
  };
}
