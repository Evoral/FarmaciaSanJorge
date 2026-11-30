/**
 * Role rules (openspec/specs/roles-personalizables/spec.md), mirrored from DB triggers (INV-ROL-001..005):
 * `ADMINISTRADOR` is locked (every consulta/gestion permiso, never operativo), `DIRECTOR_TECNICO` is
 * editable but never deletable (INV-DT-001), and `SISTEMA` is internal and never shown or assignable.
 */
import { z } from "zod";
import type { CategoriaPermiso, Permiso } from "@/modules/auth/domain/permisos";
import { esPermisoAsignableARol, PERMISOS_BASE_DE_ROL, PERMISOS_OPERATIVOS } from "@/modules/auth/domain/permisos";

export const ROL_ADMINISTRADOR = "ADMINISTRADOR" as const;
export const ROL_DIRECTOR_TECNICO = "DIRECTOR_TECNICO" as const;
export const ROL_SISTEMA = "SISTEMA" as const;

/** Roles a cuenta de sector can never hold (INV-SEC-001, openspec/specs/cuentas-de-sector/spec.md). */
export const ROLES_VEDADOS_A_SECTOR: readonly string[] = [ROL_ADMINISTRADOR, ROL_DIRECTOR_TECNICO];

/** Matches DB CHECK `rol_codigo_formato`. */
export const CODIGO_ROL_REGEX = /^[A-Z][A-Z0-9_]{0,59}$/;

export const NOMBRE_ROL_MAX = 80;
export const DESCRIPCION_ROL_MAX = 500;

export const codigoRolAsignableSchema = z
  .string()
  .trim()
  .regex(CODIGO_ROL_REGEX, "Rol inválido.")
  .refine((codigo) => codigo !== ROL_SISTEMA, "El rol interno del sistema no se puede asignar.");

export const permisoDeRolSchema = z.custom<Permiso>(
  (value) => typeof value === "string" && esPermisoAsignableARol(value),
  "Permiso desconocido o que no se puede asignar a un rol.",
);

export const permisosDeRolSchema = z.array(permisoDeRolSchema).max(500);

export interface RolIdentidad {
  codigo: string;
  esAdministrador: boolean;
}

export type ProteccionRol = "BLOQUEADO" | "INTERNO" | "NO_ELIMINABLE" | "NINGUNA";

export function proteccionDeRol(rol: RolIdentidad): ProteccionRol {
  if (rol.esAdministrador || rol.codigo === ROL_ADMINISTRADOR) return "BLOQUEADO";
  if (rol.codigo === ROL_SISTEMA) return "INTERNO";
  if (rol.codigo === ROL_DIRECTOR_TECNICO) return "NO_ELIMINABLE";
  return "NINGUNA";
}

export function esRolAsignable(rol: Pick<RolIdentidad, "codigo">): boolean {
  return rol.codigo !== ROL_SISTEMA;
}

export function esRolEditable(rol: RolIdentidad): boolean {
  const proteccion = proteccionDeRol(rol);
  return proteccion !== "BLOQUEADO" && proteccion !== "INTERNO";
}

export function esRolEliminable(rol: RolIdentidad): boolean {
  return proteccionDeRol(rol) === "NINGUNA";
}

export function motivoNoEditable(rol: RolIdentidad): string | null {
  switch (proteccionDeRol(rol)) {
    case "BLOQUEADO":
      return "El rol Administrador tiene siempre todos los permisos de consulta y gestión (sin actos operativos) y no se puede modificar.";
    case "INTERNO":
      return "El rol interno del sistema no se puede modificar.";
    default:
      return null;
  }
}

export function motivoNoEliminable(rol: RolIdentidad, cantidadUsuarios: number): string | null {
  switch (proteccionDeRol(rol)) {
    case "BLOQUEADO":
      return "El rol Administrador no se puede eliminar.";
    case "INTERNO":
      return "El rol interno del sistema no se puede eliminar.";
    case "NO_ELIMINABLE":
      return "El rol Director Técnico no se puede eliminar: las designaciones de Director Técnico dependen de él.";
    default:
      break;
  }
  if (cantidadUsuarios > 0) {
    return cantidadUsuarios === 1
      ? "No se puede eliminar: 1 usuario tiene este rol. Quitáselo antes de eliminarlo."
      : `No se puede eliminar: ${cantidadUsuarios} usuarios tienen este rol. Quitáselo antes de eliminarlo.`;
  }
  return null;
}

/** Escalation rule: nobody edits or deletes a role they hold themselves. */
export function motivoNoGestionable(rolCodigo: string, rolesDelActor: readonly string[]): string | null {
  return rolesDelActor.includes(rolCodigo) ? "No podés modificar ni eliminar un rol que tenés asignado." : null;
}

export type ResolucionPermisos = { ok: true; permisos: Permiso[] } | { ok: false; noOtorgables: Permiso[] };

/**
 * Grantable permisos: held permisos plus all `operativo` permisos when the actor is ADMINISTRADOR
 * (admins do not exercise operational acts themselves, but decide who may).
 */
export function permisosOtorgables(delActor: ReadonlySet<Permiso>, actorEsAdministrador: boolean): Set<Permiso> {
  const otorgables = new Set<Permiso>(delActor);
  if (actorEsAdministrador) {
    for (const permiso of PERMISOS_OPERATIVOS) otorgables.add(permiso);
  }
  return otorgables;
}

/**
 * Computes final role permisos: rejects requested permisos outside `otorgables` unless already held,
 * keeps existing permisos outside `otorgables` untouched (disabled checkboxes are not submitted),
 * and always includes `PERMISOS_BASE_DE_ROL`.
 */
export function resolverPermisosDeRol(params: {
  solicitados: readonly Permiso[];
  actuales: readonly Permiso[];
  otorgables: ReadonlySet<Permiso>;
}): ResolucionPermisos {
  const base: ReadonlySet<string> = new Set(PERMISOS_BASE_DE_ROL);
  const actuales = new Set<Permiso>(params.actuales);

  const noOtorgables = [...new Set(params.solicitados)].filter(
    (permiso) => !base.has(permiso) && !params.otorgables.has(permiso) && !actuales.has(permiso),
  );
  if (noOtorgables.length > 0) {
    return { ok: false, noOtorgables: noOtorgables.sort() };
  }

  const resultado = new Set<Permiso>(PERMISOS_BASE_DE_ROL);
  for (const permiso of params.solicitados) {
    if (params.otorgables.has(permiso)) resultado.add(permiso);
  }
  for (const permiso of params.actuales) {
    if (!params.otorgables.has(permiso)) resultado.add(permiso);
  }
  return { ok: true, permisos: [...resultado].sort() };
}

/** Escalation rule: actors cannot assign a role with permisos outside `otorgables`. */
export function permisosFueraDeAlcance(permisosDelRol: readonly Permiso[], otorgables: ReadonlySet<Permiso>): Permiso[] {
  return permisosDelRol.filter((permiso) => !otorgables.has(permiso));
}

/** Derives an immutable `codigo` (INV-ROL-001) unique against `existentes`. */
export function generarCodigoRol(nombre: string, existentes: ReadonlySet<string>): string {
  let base = nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 50)
    .replace(/_+$/g, "");
  if (!/^[A-Z]/.test(base)) base = base ? `ROL_${base}`.slice(0, 50) : "ROL";

  if (!existentes.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const candidato = `${base}_${n}`;
    if (!existentes.has(candidato)) return candidato;
  }
}

export function grupoDePermiso(codigo: string): string {
  const punto = codigo.indexOf(".");
  return punto === -1 ? codigo : codigo.slice(0, punto);
}

export const GRUPO_PERMISO_LABELS: Readonly<Record<string, string>> = {
  auth: "Sesión y cuenta",
  usuarios: "Usuarios",
  dt: "Directores técnicos",
  roles: "Roles",
  config: "Configuración",
  unidades: "Unidades de medida",
  drogas: "Drogas",
  proveedores: "Proveedores",
  medicos: "Médicos",
  repartidores: "Repartidores",
  pacientes: "Clientes",
  precios: "Precios",
  costos: "Costos de proveedores",
  stock: "Stock",
  recetas: "Recetas",
  fichas: "Fichas técnicas",
  cotizaciones: "Precios",
  preparaciones: "Preparaciones",
  etiquetas: "Etiquetas",
  libro: "Libro recetario",
  cierres: "Cierres diarios",
  libros: "Libros rubricados",
  entregas: "Entregas",
  archivo: "Archivo de recetas",
  reportes: "Reportes",
  auditoria: "Auditoría",
  ayuda: "Ayuda",
};

export function etiquetaGrupoPermiso(grupo: string): string {
  return Object.hasOwn(GRUPO_PERMISO_LABELS, grupo) ? GRUPO_PERMISO_LABELS[grupo]! : grupo.charAt(0).toUpperCase() + grupo.slice(1);
}

export interface PermisoCatalogo {
  codigo: Permiso;
  descripcion: string;
  categoria: CategoriaPermiso;
}

export const CATEGORIA_PERMISO_LABELS: Readonly<Record<CategoriaPermiso, string>> = {
  operativo: "Operativo",
  consulta: "Consulta",
  gestion: "Gestión",
  sistema: "Sistema",
};

export interface GrupoPermisos {
  grupo: string;
  etiqueta: string;
  permisos: PermisoCatalogo[];
}

export function agruparPermisos(catalogo: readonly PermisoCatalogo[]): GrupoPermisos[] {
  const grupos = new Map<string, GrupoPermisos>();
  for (const permiso of catalogo) {
    const grupo = grupoDePermiso(permiso.codigo);
    let entry = grupos.get(grupo);
    if (!entry) {
      entry = { grupo, etiqueta: etiquetaGrupoPermiso(grupo), permisos: [] };
      grupos.set(grupo, entry);
    }
    entry.permisos.push(permiso);
  }
  return [...grupos.values()];
}
