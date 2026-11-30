/** Persistent `role="status"` text: region stays mounted so screen readers announce text changes; errors use `role="alert"`. */
export const MENSAJE_ANUNCIO_LEYENDO = "Leyendo…";
export const MENSAJE_ANUNCIO_LEIDA = "Receta leída. Revisá la vista previa.";

export function textoAnuncioLectura({ isPending, status, importando }: { isPending: boolean; status: "idle" | "error" | "success"; importando: boolean }): string {
  if (isPending) return MENSAJE_ANUNCIO_LEYENDO;
  return status === "success" && importando ? MENSAJE_ANUNCIO_LEIDA : "";
}
