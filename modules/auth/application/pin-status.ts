/** Query: whether the current usuario has an active (configured, non-blocked) PIN. Reuses `auth.login` like `reautenticar`. */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { loadPinEstado } from "../infrastructure/usuario-repository";

export const pinDisponibleQuery = defineQuery({
  name: "auth.pin.disponible",
  permiso: "auth.login",
  input: z.object({}),
  handler: async ({ tx, session }) => {
    const pinEstado = await loadPinEstado(tx, session.usuario.id);
    return pinEstado !== null && pinEstado.pinHash !== null && !pinEstado.pinBloqueado;
  },
});

export async function pinDisponible(): Promise<boolean> {
  return pinDisponibleQuery.execute({});
}
