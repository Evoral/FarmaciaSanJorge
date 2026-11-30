/**
 * Falls back to `valorPorDefecto` with `actualizadoEn: null` if a tenant's
 * seeded row (`fsj.crear_tenant_interno`) is missing, distinguishing unsaved defaults.
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { PARAMETRO_CLAVES, PARAMETROS_REGISTRY, type ParametroOpcion } from "../domain/parametros-registry";
import { listParametrosTenant } from "../infrastructure/parametro-repository";

const listParametrosInput = z.object({});

export interface ParametroListItem {
  clave: string;
  label: string;
  descripcion: string;
  valor: string;
  actualizadoEn: Date | null;
  opciones?: readonly ParametroOpcion[];
}

export const listParametrosQuery = defineQuery({
  name: "parametros.list",
  permiso: "config.ver",
  input: listParametrosInput,
  handler: async ({ tx, session }) => {
    const rows = await listParametrosTenant(tx, session.tenantId, PARAMETRO_CLAVES);
    const porClave = new Map(rows.map((row) => [row.clave, row]));

    return PARAMETRO_CLAVES.map((clave): ParametroListItem => {
      const definicion = PARAMETROS_REGISTRY[clave];
      const row = porClave.get(clave);
      return {
        clave,
        label: definicion.label,
        descripcion: definicion.descripcion,
        valor: row?.valor ?? definicion.valorPorDefecto,
        actualizadoEn: row?.actualizadoEn ?? null,
        ...(definicion.tipo === "OPCION" ? { opciones: definicion.opciones } : {}),
      };
    });
  },
});

export async function listParametros(): Promise<ParametroListItem[]> {
  return listParametrosQuery.execute({});
}
