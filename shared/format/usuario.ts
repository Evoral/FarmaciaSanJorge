/**
 * Formats usuario names for listings/pickers, flagging the locked ADMINISTRADOR
 * role (`Admin`) so an owner holding both Admin and DT accounts is not confused.
 */
export const ETIQUETA_ADMINISTRADOR = "Admin";

export interface UsuarioNombrable {
  nombre: string;
  apellido: string;
  esAdministrador?: boolean;
}

export function nombreDeUsuario(usuario: UsuarioNombrable, orden: "nombre" | "apellido" = "nombre"): string {
  const nombre = orden === "apellido" ? `${usuario.apellido}, ${usuario.nombre}` : `${usuario.nombre} ${usuario.apellido}`;
  return usuario.esAdministrador ? `${nombre} (${ETIQUETA_ADMINISTRADOR})` : nombre;
}
