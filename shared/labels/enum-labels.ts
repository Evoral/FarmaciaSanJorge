/**
 * Human (Spanish) labels for UI-rendered Prisma enums; keyed by enum so new
 * values fail typecheck and `tests/unit/enum-labels.test.ts`.
 */
import type {
  EstadoPreparacion,
  EstadoReceta,
  EstadoUsuario,
  FormaFarmaceutica,
  ModoExpresion,
  OrigenReceta,
  TipoLibro,
  TipoMovimiento,
  OrigenPartida,
  TipoMovimientoContralor,
} from "@/generated/prisma/enums";

export const FORMA_FARMACEUTICA_LABELS: Readonly<Record<FormaFarmaceutica, string>> = {
  CAPSULA: "Cápsula",
  COMPRIMIDO: "Comprimido",
  CREMA: "Crema",
  GEL: "Gel",
  UNGUENTO: "Ungüento",
  JARABE: "Jarabe",
  SOLUCION_USO_INTERNO: "Solución uso interno",
  SOLUCION_USO_EXTERNO: "Solución uso externo",
  SUSPENSION: "Suspensión",
  POLVO: "Polvo",
  OVULO: "Óvulo",
  SUPOSITORIO: "Supositorio",
  LOCION: "Loción",
};

export const MODO_EXPRESION_LABELS: Readonly<Record<ModoExpresion, string>> = {
  TOTAL: "Total",
  POR_DOSIS: "Por dosis",
  CS: "c.s.",
  CSP: "c.s.p.",
  CONCENTRACION: "Concentración",
};

export const ESTADO_RECETA_LABELS: Readonly<Record<EstadoReceta, string>> = {
  PENDIENTE_PREPARACION: "Pendiente de preparación",
  EN_PREPARACION: "En preparación",
  PREPARADA: "Preparada",
  ENVIADA_PEND_FIRMA: "Enviada, esperando retorno",
  ENTREGADA: "Entregada",
  ANULADA: "Anulada",
  RETIRO_VENCIDO: "Retiro vencido",
};

export const ESTADO_PREPARACION_LABELS: Readonly<Record<EstadoPreparacion, string>> = {
  INICIADA: "Iniciada",
  CONFIRMADA: "Confirmada",
  DESCARTADA: "Descartada",
};

export const ESTADO_USUARIO_LABELS: Readonly<Record<EstadoUsuario, string>> = {
  PENDIENTE_ACTIVACION: "Pendiente de activación",
  ACTIVO: "Activo",
  SUSPENDIDO: "Suspendido",
  BAJA: "Dado de baja",
};

export const ORIGEN_RECETA_LABELS: Readonly<Record<OrigenReceta, string>> = {
  PRESENCIAL: "Presencial",
  DIGITAL_PDF: "Digital (PDF o QR)",
  DIGITAL_FOTO: "Digital (foto)",
};

export const TIPO_LIBRO_LABELS: Readonly<Record<TipoLibro, string>> = {
  RECETARIO: "Recetario",
  PSICOTROPICO: "Psicotrópicos",
  ESTUPEFACIENTE: "Estupefacientes",
};

export const TIPO_MOVIMIENTO_LABELS: Readonly<Record<TipoMovimiento, string>> = {
  INGRESO_COMPRA: "Ingreso de compra",
  EGRESO_PREPARACION: "Egreso por preparación",
  AJUSTE: "Ajuste",
  INGRESO_INICIAL: "Existencia inicial",
  INGRESO_ELABORACION: "Ingreso por elaboración",
  EGRESO_ELABORACION: "Egreso por elaboración",
  CORRECCION_INICIAL_SUMA: "Existencia inicial (suma)",
  CORRECCION_INICIAL_RESTA: "Existencia inicial (resta)",
};

/** Partida origin (openspec/specs/existencia-inicial/spec.md). */
export const ORIGEN_PARTIDA_LABELS: Readonly<Record<OrigenPartida, string>> = {
  COMPRA: "Compra",
  EXISTENCIA_INICIAL: "Existencia inicial",
  ELABORACION_PROPIA: "Elaborado en farmacia",
};

export const ETIQUETA_SIN_PROVEEDOR = "Sin proveedor (existencia inicial)";

export const ETIQUETA_ELABORADO_EN_FARMACIA = "Elaborado en farmacia";

export function etiquetaSinProveedor(origen: OrigenPartida): string {
  return origen === "ELABORACION_PROPIA" ? ETIQUETA_ELABORADO_EN_FARMACIA : ETIQUETA_SIN_PROVEEDOR;
}

export const TIPO_MOVIMIENTO_CONTRALOR_LABELS: Readonly<Record<TipoMovimientoContralor, string>> = {
  APERTURA: "Apertura",
  INGRESO: "Ingreso",
  EGRESO: "Egreso",
  AJUSTE: "Ajuste",
};

/** Fallback to raw value when outside the enum (old rows or filter params). */
export function etiquetaDe<K extends string>(labels: Readonly<Record<K, string>>, valor: string): string {
  return Object.hasOwn(labels, valor) ? labels[valor as K] : valor;
}
