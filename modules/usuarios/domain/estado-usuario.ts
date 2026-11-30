/**
 * Pure mirror of DB trigger `fsj.usuario_validar_transicion_estado` (INV-USR-006) so the
 * application layer can reject illegal transitions with a Spanish message before opening a
 * transaction. `BAJA` is terminal (no reactivation transition).
 */
export type EstadoUsuario = "PENDIENTE_ACTIVACION" | "ACTIVO" | "SUSPENDIDO" | "BAJA";

const TRANSICIONES_VALIDAS: Record<EstadoUsuario, readonly EstadoUsuario[]> = {
  PENDIENTE_ACTIVACION: ["ACTIVO", "BAJA"],
  ACTIVO: ["SUSPENDIDO", "PENDIENTE_ACTIVACION", "BAJA"],
  SUSPENDIDO: ["ACTIVO", "PENDIENTE_ACTIVACION", "BAJA"],
  BAJA: [],
};

export function esTransicionValida(actual: EstadoUsuario, nuevo: EstadoUsuario): boolean {
  if (actual === nuevo) return true;
  return TRANSICIONES_VALIDAS[actual].includes(nuevo);
}

export function explicarTransicionInvalida(actual: EstadoUsuario, nuevo: EstadoUsuario): string | null {
  if (esTransicionValida(actual, nuevo)) return null;
  if (actual === "BAJA") {
    return "El usuario está dado de baja. La baja es definitiva y no admite reactivación.";
  }
  return `No se puede pasar de ${actual} a ${nuevo}.`;
}
