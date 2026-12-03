/**
 * FormData field names for cuenta-de-sector operador credentials
 * (openspec/specs/cuentas-de-sector/spec.md), derived from the domain catalog;
 * safe for client imports.
 */
import { METODO_POR_DEFECTO, METODOS } from "@/modules/auth/domain/verificacion/catalogo";
import type { MetodoVerificacion } from "@/modules/auth/domain/verificacion/metodo";

export const CAMPO_OPERADOR_METODO = "operadorMetodo";

export function campoDeOperador(clave: string): string {
  return `operador${clave[0]!.toUpperCase()}${clave.slice(1)}`;
}

export const CAMPOS_DE_OPERADOR: readonly string[] = Object.values(METODOS).flatMap((metodo) =>
  metodo.claves.map(campoDeOperador),
);

export function camposDeOperador(metodo: string | undefined): string[] {
  const descripcion = metodo && Object.hasOwn(METODOS, metodo) ? METODOS[metodo as MetodoVerificacion] : METODOS[METODO_POR_DEFECTO];
  return descripcion.claves.map(campoDeOperador);
}

export const CLAVES_Y_CAMPOS_DE_PRUEBA: readonly string[] = Object.values(METODOS).flatMap((metodo) =>
  metodo.claves.flatMap((clave) => [clave, campoDeOperador(clave)]),
);
