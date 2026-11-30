"use server";

/** Search text travels in POST body, never URL. Returns a result object so Spanish error messages reach the client instead of being masked in production. */
import { buscarRepartidores } from "@/modules/repartidores/application/buscar-repartidores";
import type { RepartidorOpcion } from "@/modules/repartidores/domain/repartidor";
import { actionErrorMessage } from "@/shared/ui/action-error";

export type BuscarRepartidoresResult = { status: "success"; repartidores: RepartidorOpcion[] } | { status: "error"; message: string };

export async function buscarRepartidoresAction(texto: string, soloActivos: boolean): Promise<BuscarRepartidoresResult> {
  try {
    const repartidores = await buscarRepartidores({ texto: String(texto ?? "").slice(0, 100), soloActivos: soloActivos !== false });
    return { status: "success", repartidores };
  } catch (error) {
    return { status: "error", message: actionErrorMessage(error, "No se pudo buscar repartidores.") };
  }
}
