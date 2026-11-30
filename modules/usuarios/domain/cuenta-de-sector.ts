/**
 * Cuentas de sector (openspec/specs/cuentas-de-sector/spec.md) have no apellido or DNI,
 * but `fsj.usuario` requires both and enforces unique `dni` per farmacia, so both are
 * derived from the sector name (e.g. "Laboratorio" -> "Sector", "Laboratorio", "SECTOR-LABORATORIO").
 */
export const NOMBRE_DE_CUENTA_DE_SECTOR = "Sector";

const PREFIJO_DNI_DE_SECTOR = "SECTOR-";

export interface IdentidadDeCuentaDeSector {
  nombre: string;
  apellido: string;
  dni: string;
}

export function identidadDeCuentaDeSector(nombreDelSector: string): IdentidadDeCuentaDeSector | null {
  const apellido = nombreDelSector.trim().replace(/\s+/g, " ");
  const clave = apellido
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (clave.length === 0) return null;
  return { nombre: NOMBRE_DE_CUENTA_DE_SECTOR, apellido, dni: `${PREFIJO_DNI_DE_SECTOR}${clave}` };
}
