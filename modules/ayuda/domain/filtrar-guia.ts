/**
 * Fail-closed: entries with empty `permisos` are excluded because `[].every(...)`
 * is true and would leak them to unauthorized roles.
 */
import type { Permiso } from "@/shared/auth/authorize";
import type { EntradaGuia, GuiaAyuda } from "./guia";

export function filtrarGuia(
  guia: GuiaAyuda,
  permisos: ReadonlySet<Permiso>
): EntradaGuia[] {
  return guia.filter((entrada) => {
    if (entrada.permisos.length === 0) {
      return false;
    }
    return entrada.permisos.every((permiso) => permisos.has(permiso));
  });
}
