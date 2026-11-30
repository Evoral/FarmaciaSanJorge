"use server";

import { listDrogas } from "@/modules/drogas/application/list-drogas";
import type { SugerenciaNavegable } from "@/shared/ui/buscador-navegable";

export async function buscarDrogasCatalogoAction(busqueda: string): Promise<SugerenciaNavegable[]> {
  const search = String(busqueda ?? "").trim().slice(0, 100);
  const result = await listDrogas({ search: search || undefined, page: 1, pageSize: 10 });
  return result.items.map((droga) => ({
    id: droga.id,
    label: droga.fechaBaja ? `${droga.nombre} (baja)` : droga.nombre,
    description: droga.unidadBaseSimbolo,
    sinonimo: droga.sinonimoCoincidente,
  }));
}

export interface DrogaExistente {
  id: string;
  nombre: string;
  sinonimos: string[];
  sinonimoCoincidente: string | null;
  baja: boolean;
}

/** Live duplicate check (openspec/specs/sinonimos-droga/spec.md); the command re-checks on submit. */
export async function buscarDrogasExistentesAction(texto: string): Promise<DrogaExistente[]> {
  const search = String(texto ?? "").trim().slice(0, 100);
  if (search.length === 0) return [];
  const result = await listDrogas({ search, page: 1, pageSize: 6 });
  return result.items.map((droga) => ({
    id: droga.id,
    nombre: droga.nombre,
    sinonimos: droga.sinonimos,
    sinonimoCoincidente: droga.sinonimoCoincidente,
    baja: droga.fechaBaja !== null,
  }));
}
