import { z } from "zod";
import { nonEmptyString } from "@/shared/validation";
import type { Permiso } from "@/modules/auth/domain/permisos";
import { DESCRIPCION_ROL_MAX, NOMBRE_ROL_MAX, permisosDeRolSchema } from "../domain/roles";

export const datosDeRolInput = {
  nombre: nonEmptyString.pipe(z.string().max(NOMBRE_ROL_MAX, `Como máximo ${NOMBRE_ROL_MAX} caracteres.`)),
  descripcion: z
    .string()
    .trim()
    .max(DESCRIPCION_ROL_MAX, `Como máximo ${DESCRIPCION_ROL_MAX} caracteres.`)
    .optional()
    .transform((value) => (value ? value : null)),
  permisos: permisosDeRolSchema.transform((permisos) => [...new Set(permisos)]),
};

export function snapshotDeRol(rol: { codigo: string; nombre: string; descripcion: string | null; permisos: readonly Permiso[] }) {
  return { codigo: rol.codigo, nombre: rol.nombre, descripcion: rol.descripcion, permisos: [...rol.permisos].sort() };
}
