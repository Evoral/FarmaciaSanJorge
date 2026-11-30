/**
 * Repartidores are not `usuario` rows and never log in (openspec/specs/envios-repartidores/spec.md).
 * Soft-deleted via `activo`: excluded from new envíos while preserving past ones.
 */
import { z } from "zod";

/** Mirrors `repartidor_*_check` DB constraints. */
export const NOMBRE_MAX_LENGTH = 100;
export const APELLIDO_MAX_LENGTH = 100;
export const TELEFONO_MAX_LENGTH = 30;

export function normalizarTexto(texto: string): string {
  return texto.trim().replace(/\s+/g, " ");
}

function campoRequerido(max: number) {
  return z
    .string()
    .transform(normalizarTexto)
    .pipe(z.string().min(1, "Este campo no puede estar vacío.").max(max, `No puede superar los ${max} caracteres.`));
}

export const repartidorDatosShape = {
  nombre: campoRequerido(NOMBRE_MAX_LENGTH),
  apellido: campoRequerido(APELLIDO_MAX_LENGTH),
  telefono: campoRequerido(TELEFONO_MAX_LENGTH),
} as const;

export interface RepartidorOpcion {
  id: string;
  nombre: string;
  apellido: string;
  telefono: string;
  activo: boolean;
}

export function formatearNombreRepartidor(repartidor: Pick<RepartidorOpcion, "nombre" | "apellido">): string {
  return `${repartidor.apellido}, ${repartidor.nombre}`;
}

export function formatearRepartidorOpcion(repartidor: RepartidorOpcion): string {
  const base = `${formatearNombreRepartidor(repartidor)} · ${repartidor.telefono}`;
  return repartidor.activo ? base : `${base} (inactivo)`;
}
