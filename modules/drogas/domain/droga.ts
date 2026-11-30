import { z } from "zod";
import { Decimal } from "decimal.js";
import { interpretarNumero } from "@/shared/decimal/numero-ingresado";

export const TIPOS_CONTROL = ["NINGUNO", "PSICOTROPICO", "ESTUPEFACIENTE"] as const;
export type TipoControl = (typeof TIPOS_CONTROL)[number];

const TIPOS_CONTROL_SET: ReadonlySet<string> = new Set(TIPOS_CONTROL);

export function esTipoControl(value: string): value is TipoControl {
  return TIPOS_CONTROL_SET.has(value);
}

export const TIPO_CONTROL_LABELS: Record<TipoControl, string> = {
  NINGUNO: "Ninguno",
  PSICOTROPICO: "Psicotrópico",
  ESTUPEFACIENTE: "Estupefaciente",
};

/** Mirrors DB CHECK `droga_es_controlada_check` as a pre-DB check for a clear Spanish form error. */
export function tipoControlValido(esControlada: boolean, tipoControl: TipoControl): boolean {
  return esControlada === (tipoControl !== "NINGUNO");
}

/** DROGA = active ingredient; EXCIPIENTE and MATERIAL are insumos (same stock/cost tracking, excluded from libro recetario and never controlled). */
export const CLASES_DROGA = ["DROGA", "EXCIPIENTE", "MATERIAL"] as const;
export type ClaseDroga = (typeof CLASES_DROGA)[number];

export const CLASE_DROGA_LABELS: Record<ClaseDroga, string> = {
  DROGA: "Droga",
  EXCIPIENTE: "Excipiente",
  MATERIAL: "Material",
};

/** Mirrors DB CHECK `droga_clase_no_controlada_check`: only a DROGA can be controlled. */
export function claseValida(clase: ClaseDroga, tipoControl: TipoControl): boolean {
  return clase === "DROGA" || tipoControl === "NINGUNO";
}

export const MENSAJE_INSUMO_CONTROLADO = "Un excipiente o material no puede ser controlado: elegí la clase Droga o el tipo de control Ninguno.";

/** Mirrors DB CHECK `droga_se_dosifica_en_ui_clase_check`: only a DROGA can be dosed in U.I. */
export function seDosificaEnUiValida(seDosificaEnUi: boolean, clase: ClaseDroga): boolean {
  return !seDosificaEnUi || clase === "DROGA";
}

export const MENSAJE_UI_SOLO_DROGA = "Solo una droga (no un excipiente ni material) puede dosificarse en U.I.";
export const MENSAJE_UI_REQUIERE_MASA = "Para dosificar en U.I. la unidad base debe ser de masa (por ejemplo g o mg).";
export const MENSAJE_UI_PARTIDAS_EN_STOCK = "No se puede quitar la dosificación en U.I. mientras haya partidas en U.I. con stock disponible.";
export const MENSAJE_CONCENTRACION_PARTIDAS_EN_STOCK =
  "No se puede quitar \"Admite concentración\" mientras haya partidas de más de 100 % con stock disponible.";

/** Once a droga has any partida, esControlada/tipoControl/unidadBaseId become immutable so the contralor ledger's continuity is preserved. */
export function puedeCambiarClasificacion(tienePartidas: boolean): boolean {
  return !tienePartidas;
}

/** Mirrors DB CHECK `droga_stock_minimo_check` (`>= 0`); kept local because `shared/validation` has no `>= 0` variant. */
export const nonNegativeDecimalString = z
  .string()
  .trim()
  .min(1, "Este campo no puede estar vacío.")
  .transform((value, ctx) => {
    const numero = interpretarNumero(value);
    if (!numero.ok) {
      ctx.addIssue({ code: "custom", message: numero.mensaje });
      return z.NEVER;
    }
    const parsed = new Decimal(numero.valor);
    if (!parsed.isFinite() || parsed.isNegative()) {
      ctx.addIssue({ code: "custom", message: "Debe ser cero o mayor." });
      return z.NEVER;
    }
    return parsed;
  });
