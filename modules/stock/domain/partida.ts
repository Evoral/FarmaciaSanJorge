import { z } from "zod";
import { Decimal } from "decimal.js";
import { DomainError, ValidationError } from "@/shared/errors";
import { interpretarNumero } from "@/shared/decimal/numero-ingresado";
import { CADENAS_CONVERTIBLES, UNIDADES_PRACTICAS } from "@/shared/format/cantidad";
import { parsearActividad } from "./actividad";

export const MOTIVOS_AJUSTE = ["ROTURA", "DERRAME", "VENCIMIENTO", "PREPARACION_DESCARTADA", "DIFERENCIA_ARQUEO"] as const;
export type MotivoAjuste = (typeof MOTIVOS_AJUSTE)[number];

const MOTIVOS_AJUSTE_SET: ReadonlySet<string> = new Set(MOTIVOS_AJUSTE);
export function esMotivoAjuste(value: string): value is MotivoAjuste {
  return MOTIVOS_AJUSTE_SET.has(value);
}

export const MOTIVO_AJUSTE_LABELS: Record<MotivoAjuste, string> = {
  ROTURA: "Rotura",
  DERRAME: "Derrame",
  VENCIMIENTO: "Vencimiento",
  PREPARACION_DESCARTADA: "Preparación descartada",
  DIFERENCIA_ARQUEO: "Diferencia de arqueo",
};

export const positiveDecimalString = z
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
    if (!parsed.isFinite() || !parsed.greaterThan(0)) {
      ctx.addIssue({ code: "custom", message: "Debe ser mayor que cero." });
      return z.NEVER;
    }
    return parsed;
  });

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

/** Above 100 the potencia is an extract ratio (300 % = 3:1); 1000 % (10:1) is the ceiling `partida_potencia_declarada_check` enforces (0138). */
export const POTENCIA_MAXIMA = "1000";
export const MENSAJE_POTENCIA_FUERA_DE_RANGO = "La pureza debe ser mayor que 0 y como máximo 1000 % (extracto 10:1).";
export const MENSAJE_CONCENTRACION_NO_ADMITIDA =
  "Esta droga no admite concentración mayor a 100 %. Si es un extracto o un lote más concentrado, habilitalo en la droga.";

/** A potencia above 100 % on a droga without `admiteConcentracion` (migration 0139's `trg_partida_validar_concentracion`). */
export function concentracionNoAdmitida(potencia: Decimal | string | null | undefined, admiteConcentracion: boolean): boolean {
  if (admiteConcentracion || potencia === null || potencia === undefined) return false;
  if (typeof potencia !== "string") return potencia.greaterThan(100);
  const numero = interpretarNumero(potencia);
  return numero.ok && new Decimal(numero.valor).greaterThan(100);
}

export const potenciaDeclaradaString = z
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
    if (!parsed.isFinite() || !parsed.greaterThan(0) || parsed.greaterThan(POTENCIA_MAXIMA)) {
      ctx.addIssue({ code: "custom", message: MENSAJE_POTENCIA_FUERA_DE_RANGO });
      return z.NEVER;
    }
    return parsed;
  });

export const TIPOS_INGRESO_PARTIDA = ["GRAMOS", "UI"] as const;
export type TipoIngresoPartida = (typeof TIPOS_INGRESO_PARTIDA)[number];

export function parsearActividadOValor(raw: string): { ok: true; uiPorGramo: Decimal } | { ok: false; mensaje: string } {
  const limpio = raw.trim();
  if (!limpio) {
    return { ok: false, mensaje: "Ingresá la actividad (ej. 1000 U.I. cada 10 g)." };
  }
  const numero = interpretarNumero(limpio);
  if (numero.ok) {
    const parsed = new Decimal(numero.valor);
    if (!parsed.isFinite() || !parsed.greaterThan(0)) {
      return { ok: false, mensaje: "La actividad (U.I./g) debe ser mayor que cero." };
    }
    return { ok: true, uiPorGramo: parsed };
  }
  return parsearActividad(limpio);
}

export const actividadDeclaradaString = z
  .string()
  .trim()
  .min(1, "Ingresá la actividad (ej. 1000 U.I. cada 10 g).")
  .transform((value, ctx) => {
    const res = parsearActividadOValor(value);
    if (!res.ok) {
      ctx.addIssue({ code: "custom", message: res.mensaje });
      return z.NEVER;
    }
    return res.uiPorGramo;
  });

export function validarTipoIngresoPartida(
  params: {
    seDosificaEnUi: boolean;
    /** Omitted = not admitted: a potencia above 100 % is rejected. */
    admiteConcentracion?: boolean;
    tipoIngreso?: TipoIngresoPartida | null;
    potenciaDeclarada?: string | null;
    actividadDeclarada?: string | null;
  },
  campo: (nombre: string) => string = (n) => n,
): void {
  const tienePotencia = Boolean(params.potenciaDeclarada && params.potenciaDeclarada.trim() !== "");
  const tieneActividad = Boolean(params.actividadDeclarada && params.actividadDeclarada.trim() !== "");

  if (tienePotencia && tieneActividad) {
    throw new DomainError("Una partida no puede tener pureza (%) y actividad (U.I./g) al mismo tiempo.", {
      fields: [campo("actividadDeclarada"), campo("potenciaDeclarada")],
    });
  }

  if (concentracionNoAdmitida(params.potenciaDeclarada, params.admiteConcentracion ?? false)) {
    throw new ValidationError(MENSAJE_CONCENTRACION_NO_ADMITIDA, { fields: [campo("potenciaDeclarada")] });
  }

  if (!params.seDosificaEnUi) {
    if (params.tipoIngreso === "UI" || tieneActividad) {
      throw new ValidationError("Esta droga no se dosifica en U.I.", { fields: [campo("actividadDeclarada")] });
    }
    return;
  }

  if (!params.tipoIngreso) {
    throw new ValidationError("Elegí si la partida ingresa en gramos o en U.I.", { fields: [campo("tipoIngreso")] });
  }

  if (params.tipoIngreso === "UI") {
    if (!tieneActividad) {
      throw new ValidationError("Ingresá la actividad en U.I. (ej. 1000 U.I. cada 10 g).", {
        fields: [campo("actividadDeclarada")],
      });
    }
    if (tienePotencia) {
      throw new ValidationError("Una partida en U.I. no lleva pureza en porcentaje.", {
        fields: [campo("potenciaDeclarada")],
      });
    }
  } else {
    if (tieneActividad) {
      throw new ValidationError("Una partida en gramos no lleva actividad en U.I.", {
        fields: [campo("actividadDeclarada")],
      });
    }
  }
}

/** `fecha_vencimiento` must be strictly after `jornadaActual` (enforced in app; no DB CHECK). */
export function esFechaVencimientoFutura(fechaVencimiento: string, jornadaActual: string): boolean {
  return fechaVencimiento > jornadaActual;
}

export function ajusteExcedeSaldo(cantidadAjuste: Decimal, cantidadDisponible: Decimal): boolean {
  return cantidadAjuste.greaterThan(cantidadDisponible);
}

export interface UnidadParaAjuste {
  id: string;
  codigo: string;
  tipoMagnitud: string;
  fechaBaja: Date | null;
}

export type RechazoUnidadAjuste = "BAJA" | "OTRA_MAGNITUD" | "NO_HABILITADA";

export function rechazoUnidadAjuste(unidad: UnidadParaAjuste, unidadBase: UnidadParaAjuste): RechazoUnidadAjuste | null {
  if (unidad.id === unidadBase.id) return null;
  if (unidad.tipoMagnitud !== unidadBase.tipoMagnitud) return "OTRA_MAGNITUD";
  if (unidad.fechaBaja !== null) return "BAJA";
  const baseConvertible = CADENAS_CONVERTIBLES[unidadBase.tipoMagnitud]?.includes(unidadBase.codigo) ?? false;
  const practica = UNIDADES_PRACTICAS[unidadBase.tipoMagnitud]?.includes(unidad.codigo) ?? false;
  return baseConvertible && practica ? null : "NO_HABILITADA";
}

/** Kept in sync with `modules/parametros/domain/parametros-registry.ts` (module boundary prevents importing it). */
export const DIAS_ALERTA_VENCIMIENTO_PARTIDA_DEFAULT = "30";

export const ORDENES_STOCK_DROGAS = ["nombre", "stock", "vencimiento"] as const;
export type OrdenStockDrogas = (typeof ORDENES_STOCK_DROGAS)[number];

export const ORDEN_STOCK_DROGAS_LABELS: Record<OrdenStockDrogas, string> = {
  nombre: "Nombre",
  stock: "Stock disponible",
  vencimiento: "Próximo vencimiento",
};

/** Controlled drogas require `asiento_contralor` once active (`fsj.movimiento_stock_validar_contralor`); `INGRESO_INICIAL` is excluded (recorded in APERTURA). */
export function requiereAsientoContralor(tipoControl: string, fechaActivacionContralor: Date | null, ahora: Date): boolean {
  return tipoControl !== "NINGUNO" && fechaActivacionContralor !== null && fechaActivacionContralor.getTime() <= ahora.getTime();
}
