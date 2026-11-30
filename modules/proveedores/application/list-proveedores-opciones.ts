/** Unpaginated vigente catalog for pickers, avoiding `listProveedores`'s 100-row cap. */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { listProveedoresOpciones as listProveedoresOpcionesRepo } from "../infrastructure/proveedor-repository";
import type { ProveedorOpcion } from "../infrastructure/proveedor-repository";

export type { ProveedorOpcion };

export const listProveedoresOpcionesQuery = defineQuery({
  name: "proveedores.opciones",
  permiso: "proveedores.gestionar",
  input: z.object({}),
  handler: async ({ tx, session }) => listProveedoresOpcionesRepo(tx, session.tenantId),
});

export async function listProveedoresOpciones(): Promise<ProveedorOpcion[]> {
  return listProveedoresOpcionesQuery.execute({});
}
