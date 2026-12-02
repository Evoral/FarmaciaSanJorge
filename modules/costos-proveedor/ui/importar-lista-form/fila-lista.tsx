"use client";

import type { BadgeTone } from "@/shared/ui/status-badge";
import type { EstadoFilaLista } from "../../domain/importacion-lista";

export const TONO_ESTADO: Readonly<Record<EstadoFilaLista, BadgeTone>> = {
  ASOCIADA: "success",
  SIN_ASOCIAR: "warn",
  DUPLICADA: "danger",
  PRECIO_INVALIDO: "danger",
  MAS_ANTIGUA: "warn",
  SIN_CAMBIOS: "neutral",
  OMITIDA_PRESENTACION: "neutral",
  OMITIDA_UNIDAD: "neutral",
  OMITIDA: "neutral",
};

export function etiquetaVariacion(pct: string): string {
  return `${pct.startsWith("-") ? "" : "+"}${pct.replace(".", ",")} %`;
}
