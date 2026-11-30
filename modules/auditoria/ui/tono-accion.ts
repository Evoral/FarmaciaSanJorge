import type { TipoAccion } from "@/generated/prisma/enums";
import type { BadgeTone } from "@/shared/ui/status-badge";

const TONO_ACCION: Partial<Record<TipoAccion, BadgeTone>> = {
  CREAR: "success",
  REACTIVAR: "success",
  ACTIVAR_CUENTA: "success",
  CREAR_ROL: "success",
  CONFIRMAR: "success",
  FIRMAR: "success",
  AUTORIZAR: "success",
  BAJA: "danger",
  ANULAR: "danger",
  DESCARTAR: "danger",
  SUSPENDER: "danger",
  QUITAR_ROL: "danger",
  DESTRUIR: "danger",
  INUTILIZAR_FOJAS: "danger",
  ELIMINAR_ROL: "danger",
  ACCESO_DENEGADO: "danger",
  LOGIN_FALLIDO_BLOQUEO: "danger",
  CORREGIR_FOLIO: "warn",
  RESTABLECER_CREDENCIAL: "warn",
};

export function tonoAccion(accion: TipoAccion): BadgeTone {
  return TONO_ACCION[accion] ?? "neutral";
}
