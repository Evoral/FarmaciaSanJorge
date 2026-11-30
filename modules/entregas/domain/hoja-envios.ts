/** Pure rules for the "Hoja de envíos" PDF (openspec/specs/envios-repartidores/spec.md E8-E11); filenames never carry patient data. */
import { formatFechaIso } from "@/shared/format/fecha";

export const MENSAJE_HOJA_ENVIOS_VACIA = "Este repartidor no tiene envíos pendientes para este filtro";

export const TEXTO_PAGO_PAGADA = "Pagada";
export const TEXTO_PAGO_IMPAGA = "IMPAGA — cobrar";

export function textoFiltroHoja(fecha: string | null): string {
  return fecha ? `Fecha de envío: ${formatFechaIso(fecha)}` : "Todos los pendientes";
}

export function textoPagoHoja(pagada: boolean): string {
  return pagada ? TEXTO_PAGO_PAGADA : TEXTO_PAGO_IMPAGA;
}

export function slugApellido(apellido: string): string {
  const slug = apellido
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "repartidor";
}

/** Never includes patient data in the filename. */
export function nombreArchivoHojaEnvios(apellido: string, fecha: string | null): string {
  return `envios-${slugApellido(apellido)}-${fecha ?? "pendientes"}.pdf`;
}
