import type { BadgeTone } from "@/shared/ui/status-badge";
import type { EstadoLoteArchivoValue } from "@/modules/archivo/domain/lote-archivo";

const TONO: Record<EstadoLoteArchivoValue, BadgeTone> = {
  EN_ARCHIVO: "neutral",
  PLAZO_CUMPLIDO: "warn",
  DESTRUCCION_SOLICITADA: "warn",
  DESTRUCCION_AUTORIZADA: "warn",
  DESTRUIDO: "neutral",
};

export function tonoEstadoLote(estado: EstadoLoteArchivoValue): BadgeTone {
  return TONO[estado];
}
