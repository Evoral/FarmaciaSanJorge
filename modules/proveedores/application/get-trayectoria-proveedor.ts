/**
 * Trayectoria query (openspec/specs/trayectoria-proveedor/spec.md). Optional blocks are
 * gated via `can()` (not separate `defineQuery` calls, which would log ACCESO_DENEGADO)
 * and skipped before querying; never reads receta/paciente data.
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { can } from "@/shared/auth/authorize";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { uuid } from "@/shared/validation";
import { DROGAS_FILTRO_MAX, PAGE_MAX_TRAYECTORIA_PROVEEDOR, PAGE_SIZE_TRAYECTORIA_PROVEEDOR, armarTrayectoriaProveedor } from "../domain/trayectoria";
import type { AccesoTrayectoriaProveedor, TrayectoriaProveedor } from "../domain/trayectoria";
import { getTrayectoriaProveedorCruda } from "../infrastructure/trayectoria-repository";

export type { TrayectoriaProveedor };

const getTrayectoriaProveedorInput = z.object({
  proveedorId: uuid,
  page: z.number().int().min(1).max(PAGE_MAX_TRAYECTORIA_PROVEEDOR).default(1),
  drogaIds: z.array(uuid).max(DROGAS_FILTRO_MAX).default([]),
});

export type GetTrayectoriaProveedorInput = z.input<typeof getTrayectoriaProveedorInput>;

export function accesoTrayectoriaProveedor(session: AuthenticatedSession): AccesoTrayectoriaProveedor {
  return {
    costos: can(session, "stock.valorizado.ver"),
    preparaciones: can(session, "preparaciones.iniciar"),
    contralor: can(session, "libro.ver"),
    correcciones: can(session, "auditoria.ver"),
    linkPartida: can(session, "stock.ver"),
  };
}

export const getTrayectoriaProveedorQuery = defineQuery({
  name: "proveedores.trayectoria",
  permiso: "proveedores.gestionar",
  input: getTrayectoriaProveedorInput,
  handler: async ({ tx, session, input }): Promise<TrayectoriaProveedor | null> => {
    const acceso = accesoTrayectoriaProveedor(session);
    const cruda = await getTrayectoriaProveedorCruda(tx, session.tenantId, input.proveedorId, input.page, PAGE_SIZE_TRAYECTORIA_PROVEEDOR, acceso, input.drogaIds);
    return cruda ? armarTrayectoriaProveedor(cruda, acceso) : null;
  },
});

export async function getTrayectoriaProveedor(input: GetTrayectoriaProveedorInput): Promise<TrayectoriaProveedor | null> {
  return getTrayectoriaProveedorQuery.execute(input);
}
