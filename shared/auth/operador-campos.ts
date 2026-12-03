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

export const PARES_DE_PRUEBA: readonly { clave: string; campo: string }[] = Object.values(METODOS).flatMap((metodo) =>
  metodo.claves.map((clave) => ({ clave, campo: campoDeOperador(clave) })),
);

export const CAMPOS_DE_OPERADOR: readonly string[] = PARES_DE_PRUEBA.map((par) => par.campo);

export function camposDeOperador(metodo: string | undefined): string[] {
  const descripcion = metodo && Object.hasOwn(METODOS, metodo) ? METODOS[metodo as MetodoVerificacion] : METODOS[METODO_POR_DEFECTO];
  return descripcion.claves.map(campoDeOperador);
}

export function tocaCampoDeOperador(fields: readonly string[] | undefined): boolean {
  return Boolean(fields?.some((field) => CAMPOS_DE_OPERADOR.includes(field)));
}

export const CLAVES_Y_CAMPOS_DE_PRUEBA: readonly string[] = PARES_DE_PRUEBA.flatMap(({ clave, campo }) => [clave, campo]);
