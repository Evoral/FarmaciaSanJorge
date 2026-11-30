/**
 * Global unit catalog shaped for `shared/format/cantidad.ts`.
 * Gated on `stock.ver` (not `unidades.editar`) so every role viewing stock can format quantities; `cache()` deduplicates per request.
 */
import { cache } from "react";
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { crearCatalogoUnidades, type CatalogoUnidades } from "@/shared/format/cantidad";
import { listCatalogoUnidades } from "../infrastructure/unidad-repository";
import type { UnidadCatalogoItem } from "../infrastructure/unidad-repository";

export const catalogoUnidadesQuery = defineQuery({
  name: "unidades.catalogo-formato",
  permiso: "stock.ver",
  input: z.object({}),
  handler: async ({ tx }): Promise<UnidadCatalogoItem[]> => listCatalogoUnidades(tx),
});

export interface CatalogoUnidadesConFilas {
  catalogo: CatalogoUnidades;
  unidades: UnidadCatalogoItem[];
}

export const getCatalogoUnidades = cache(async (): Promise<CatalogoUnidadesConFilas> => {
  const unidades = await catalogoUnidadesQuery.execute({});
  return { catalogo: crearCatalogoUnidades(unidades), unidades };
});
