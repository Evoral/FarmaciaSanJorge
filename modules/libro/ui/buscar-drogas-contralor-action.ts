"use server";

import { listDrogasContralor, type DrogaContralorOpcion } from "@/modules/libro/application/list-drogas-contralor";

export async function buscarDrogasContralorAction(busqueda: string): Promise<DrogaContralorOpcion[]> {
  return listDrogasContralor({ search: String(busqueda ?? "").slice(0, 100) });
}
