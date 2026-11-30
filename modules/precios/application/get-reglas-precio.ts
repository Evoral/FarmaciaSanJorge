/** Uses `precios.reglas.editar` because there is no separate read-only permiso for this configuration section. */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { getReglaVigente, listHistorialReglas } from "../infrastructure/regla-precio-repository";
import type { TramoGuardado } from "../infrastructure/regla-precio-repository";

export type { TramoGuardado };

const getReglasPrecioInput = z.object({});

export interface ReglaPrecioVigenteOutput {
  id: string;
  precioMinimo: string;
  tramos: TramoGuardado[];
  vigenteDesde: string;
  creadoPorNombre: string;
  creadoPorApellido: string;
}

export interface ReglaPrecioHistorialItemOutput {
  id: string;
  precioMinimo: string;
  tramos: TramoGuardado[];
  vigenteDesde: string;
  vigenteHasta: string | null;
  creadoPorNombre: string;
  creadoPorApellido: string;
}

export interface GetReglasPrecioOutput {
  vigente: ReglaPrecioVigenteOutput | null;
  historial: ReglaPrecioHistorialItemOutput[];
}

export const getReglasPrecioQuery = defineQuery({
  name: "precios.reglas.consultar",
  permiso: "precios.reglas.editar",
  input: getReglasPrecioInput,
  handler: async ({ tx, session }) => {
    const vigente = await getReglaVigente(tx, session.tenantId);
    const historial = await listHistorialReglas(tx, session.tenantId);

    return {
      vigente: vigente
        ? {
            id: vigente.id,
            precioMinimo: vigente.precioMinimo,
            tramos: vigente.tramos,
            vigenteDesde: vigente.vigenteDesde.toISOString(),
            creadoPorNombre: vigente.creadoPorNombre,
            creadoPorApellido: vigente.creadoPorApellido,
          }
        : null,
      historial: historial.map((r) => ({
        id: r.id,
        precioMinimo: r.precioMinimo,
        tramos: r.tramos,
        vigenteDesde: r.vigenteDesde.toISOString(),
        vigenteHasta: r.vigenteHasta ? r.vigenteHasta.toISOString() : null,
        creadoPorNombre: r.creadoPorNombre,
        creadoPorApellido: r.creadoPorApellido,
      })),
    };
  },
});

export async function getReglasPrecio(): Promise<GetReglasPrecioOutput> {
  return getReglasPrecioQuery.execute({});
}
