/**
 * Pending session steps (openspec/specs/contrasena-temporal/spec.md);
 * dependency-free so `shared/errors` can import without a cycle.
 */
export type PasoPendiente = "cambiar-password" | "configurar-pin";

export function rutaDelPaso(paso: PasoPendiente): "/cambiar-password" | "/configurar-pin" {
  return paso === "cambiar-password" ? "/cambiar-password" : "/configurar-pin";
}
