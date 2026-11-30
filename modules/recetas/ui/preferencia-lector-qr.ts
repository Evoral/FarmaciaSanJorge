/**
 * Per-equipo QR reader mode (openspec/specs/importacion-receta-qr/spec.md): browser-only `localStorage`
 * keyed by farmacia (never sent to server or audited); guarded against private-mode/quota errors.
 */
import { ELECCION_EQUIPO_SEGUN_FARMACIA, parseModoLectorQr, type EleccionEquipoLectorQr } from "../domain/modo-lector-qr";

export function clavePreferenciaLectorQr(tenantId: string): string {
  return `fsj.lector-qr.${tenantId}`;
}

export type AlmacenPreferencia = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function almacenDelNavegador(): AlmacenPreferencia | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function leerPreferenciaLectorQr(almacen: AlmacenPreferencia | null, tenantId: string): EleccionEquipoLectorQr {
  try {
    return parseModoLectorQr(almacen?.getItem(clavePreferenciaLectorQr(tenantId))) ?? ELECCION_EQUIPO_SEGUN_FARMACIA;
  } catch {
    return ELECCION_EQUIPO_SEGUN_FARMACIA;
  }
}

export function guardarPreferenciaLectorQr(almacen: AlmacenPreferencia | null, tenantId: string, eleccion: EleccionEquipoLectorQr): boolean {
  if (!almacen) return false;
  try {
    const clave = clavePreferenciaLectorQr(tenantId);
    if (eleccion === ELECCION_EQUIPO_SEGUN_FARMACIA) almacen.removeItem(clave);
    else almacen.setItem(clave, eleccion);
    return true;
  } catch {
    return false;
  }
}
