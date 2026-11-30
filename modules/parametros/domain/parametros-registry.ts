/**
 * Closed registry of editable `fsj.parametro` keys (unknown keys are rejected).
 * Seeded per tenant in `fsj.crear_tenant_interno`; defaults here are fallbacks.
 */
import { Decimal } from "decimal.js";
import { numeroONull } from "@/shared/decimal/numero-ingresado";
import { ALICUOTA_IVA_POR_DEFECTO, alicuotaIvaSchema } from "@/modules/costos-proveedor/domain/costo-proveedor";
import { DIAS_RETIRO_VENCIDO_DEFAULT, DIAS_RETIRO_VENCIDO_MAX } from "@/modules/entregas/domain/retiro-vencido";
import { MESES_VENCIMIENTO_PREPARADO_MAX } from "@/modules/preparaciones/domain/vencimiento";
import { ETIQUETA_MODO_LECTOR_QR, MODO_LECTOR_QR_POR_DEFECTO, MODOS_LECTOR_QR } from "@/modules/recetas/domain/modo-lector-qr";
import { DIAS_RELEVAMIENTO_INICIAL_DEFAULT, DIAS_RELEVAMIENTO_INICIAL_MAX } from "@/modules/stock/domain/existencia-inicial";

export const PARAMETRO_CLAVES = [
  "precision_balanza",
  "exceso_pesada_porcentaje",
  "tolerancia_pesada_porcentaje",
  "dias_alerta_vencimiento_partida",
  "plazo_firma_dias",
  "plazo_archivo_comun_anios",
  "plazo_archivo_controladas_anios",
  "meses_vencimiento_preparado",
  "dias_retiro_vencido",
  "dias_relevamiento_inicial",
  "alicuota_iva_porcentaje",
  "lector_qr_receta",
] as const;

export type ParametroClave = (typeof PARAMETRO_CLAVES)[number];

const PARAMETRO_CLAVE_SET: ReadonlySet<string> = new Set(PARAMETRO_CLAVES);

export function isParametroClave(value: string): value is ParametroClave {
  return PARAMETRO_CLAVE_SET.has(value);
}

/** Normalized text stored in DB (`Decimal#toString` for numbers, exact value for options). */
export type ValidacionParametro = { ok: true; valor: string } | { ok: false; error: string };

function parseDecimalOrNull(valorRaw: string): Decimal | null {
  const trimmed = valorRaw.trim();
  if (trimmed.length === 0) return null;
  // As the user types it (comma decimals); an ambiguous "1.500" is not a number here either.
  const numero = numeroONull(trimmed);
  if (numero === null) return null;
  const parsed = new Decimal(numero);
  return parsed.isFinite() ? parsed : null;
}

/**
 * Balance rounding step (openspec/specs/pesada-real/spec.md, openspec/specs/ficha-tecnica/spec.md R8).
 * Restricted to {0.1, 0.01, 0.001}, not arbitrary powers of ten.
 */
const PRECISION_BALANZA_PERMITIDOS: readonly Decimal[] = ["0.1", "0.01", "0.001"].map((v) => new Decimal(v));

function validarPrecisionBalanza(valorRaw: string): ValidacionParametro {
  const valor = parseDecimalOrNull(valorRaw);
  if (!valor) return { ok: false, error: "Debe ser un número válido." };
  if (valor.lessThanOrEqualTo(0)) return { ok: false, error: "Debe ser mayor que cero." };
  const permitido = PRECISION_BALANZA_PERMITIDOS.some((v) => valor.equals(v));
  if (!permitido) {
    return { ok: false, error: "Debe ser uno de los siguientes valores: 0.1, 0.01 o 0.001." };
  }
  return { ok: true, valor: valor.toString() };
}

/** openspec/specs/ficha-tecnica/spec.md R7 */
function validarExcesoPesadaPorcentaje(valorRaw: string): ValidacionParametro {
  const valor = parseDecimalOrNull(valorRaw);
  if (!valor) return { ok: false, error: "Debe ser un número válido." };
  if (valor.lessThan(0) || valor.greaterThan(100)) {
    return { ok: false, error: "Debe estar entre 0 y 100." };
  }
  return { ok: true, valor: valor.toString() };
}

/** openspec/specs/pesada-real/spec.md */
function validarToleranciaPesadaPorcentaje(valorRaw: string): ValidacionParametro {
  const valor = parseDecimalOrNull(valorRaw);
  if (!valor) return { ok: false, error: "Debe ser un número válido." };
  if (valor.lessThan(0) || valor.greaterThan(100)) {
    return { ok: false, error: "Debe estar entre 0 y 100." };
  }
  return { ok: true, valor: valor.toString() };
}

function validarDiasAlertaVencimientoPartida(valorRaw: string): ValidacionParametro {
  const valor = parseDecimalOrNull(valorRaw);
  if (!valor) return { ok: false, error: "Debe ser un número válido." };
  if (!valor.isInteger() || valor.lessThanOrEqualTo(0)) {
    return { ok: false, error: "Debe ser un número entero mayor que cero." };
  }
  return { ok: true, valor: valor.toString() };
}

/** openspec/specs/existencia-inicial/spec.md R6 */
function validarDiasRelevamientoInicial(valorRaw: string): ValidacionParametro {
  const valor = parseDecimalOrNull(valorRaw);
  if (!valor) return { ok: false, error: "Debe ser un número válido." };
  if (!valor.isInteger() || valor.lessThan(1) || valor.greaterThan(DIAS_RELEVAMIENTO_INICIAL_MAX)) {
    return { ok: false, error: `Debe ser un número entero entre 1 y ${DIAS_RELEVAMIENTO_INICIAL_MAX}.` };
  }
  return { ok: true, valor: valor.toString() };
}

/** Enforced by DB function `fsj.cierre_diario_calcular_fuera_de_termino` (0 = same jornada only). */
function validarPlazoFirmaDias(valorRaw: string): ValidacionParametro {
  const valor = parseDecimalOrNull(valorRaw);
  if (!valor) return { ok: false, error: "Debe ser un número válido." };
  if (!valor.isInteger() || valor.lessThan(0)) {
    return { ok: false, error: "Debe ser un número entero mayor o igual que cero." };
  }
  return { ok: true, valor: valor.toString() };
}

/** Cross-field `controladas >= comun` is not enforced here; each parameter validates independently. */
function validarPlazoArchivoAnios(valorRaw: string): ValidacionParametro {
  const valor = parseDecimalOrNull(valorRaw);
  if (!valor) return { ok: false, error: "Debe ser un número válido." };
  if (!valor.isInteger() || valor.lessThan(1)) {
    return { ok: false, error: "Debe ser un número entero mayor o igual que uno." };
  }
  return { ok: true, valor: valor.toString() };
}

function validarMesesVencimientoPreparado(valorRaw: string): ValidacionParametro {
  const valor = parseDecimalOrNull(valorRaw);
  if (!valor) return { ok: false, error: "Debe ser un número válido." };
  if (!valor.isInteger() || valor.lessThan(1) || valor.greaterThan(MESES_VENCIMIENTO_PREPARADO_MAX)) {
    return { ok: false, error: `Debe ser un número entero entre 1 y ${MESES_VENCIMIENTO_PREPARADO_MAX}.` };
  }
  return { ok: true, valor: valor.toString() };
}

/** openspec/specs/retiro-vencido/spec.md RV1/RV10 */
function validarDiasRetiroVencido(valorRaw: string): ValidacionParametro {
  const valor = parseDecimalOrNull(valorRaw);
  if (!valor) return { ok: false, error: "Debe ser un número válido." };
  if (!valor.isInteger() || valor.lessThan(0) || valor.greaterThan(DIAS_RETIRO_VENCIDO_MAX)) {
    return { ok: false, error: `Debe ser un número entero entre 0 y ${DIAS_RETIRO_VENCIDO_MAX}.` };
  }
  return { ok: true, valor: valor.toString() };
}

/** openspec/specs/costos-proveedor/spec.md R7a */
function validarAlicuotaIvaPorcentaje(valorRaw: string): ValidacionParametro {
  const resultado = alicuotaIvaSchema.safeParse(valorRaw);
  if (!resultado.success) return { ok: false, error: resultado.error.issues[0]?.message ?? "Debe ser un número válido." };
  return { ok: true, valor: new Decimal(resultado.data).toString() };
}

export interface ParametroOpcion {
  valor: string;
  label: string;
}

/** Stored as `tipo = 'TEXTO'` in `fsj.parametro`. */
function validarOpcion(opciones: readonly ParametroOpcion[]): (valorRaw: string) => ValidacionParametro {
  return (valorRaw) =>
    opciones.some((opcion) => opcion.valor === valorRaw) ? { ok: true, valor: valorRaw } : { ok: false, error: "Elegí una de las opciones." };
}

interface ParametroDefinicionBase {
  clave: ParametroClave;
  label: string;
  descripcion: string;
  /** Must match `fsj.crear_tenant_interno` seed; fallback if row is missing. */
  valorPorDefecto: string;
  validar: (valorRaw: string) => ValidacionParametro;
}

export type ParametroDefinicion =
  | (ParametroDefinicionBase & { tipo: "NUMERO" })
  | (ParametroDefinicionBase & { tipo: "OPCION"; opciones: readonly ParametroOpcion[] });

const OPCIONES_LECTOR_QR: readonly ParametroOpcion[] = MODOS_LECTOR_QR.map((modo) => ({ valor: modo, label: ETIQUETA_MODO_LECTOR_QR[modo] }));

export const PARAMETROS_REGISTRY: Record<ParametroClave, ParametroDefinicion> = {
  precision_balanza: {
    clave: "precision_balanza",
    tipo: "NUMERO",
    label: "Precisión de la balanza",
    descripcion:
      "Precisión de redondeo (múltiplo) usada al calcular la cantidad a pesar de cada línea de pesaje no manual " +
      "(openspec/specs/ficha-tecnica/spec.md, regla R8). Valores permitidos: 0.1, 0.01 o 0.001 (en gramos).",
    valorPorDefecto: "0.001",
    validar: validarPrecisionBalanza,
  },
  exceso_pesada_porcentaje: {
    clave: "exceso_pesada_porcentaje",
    tipo: "NUMERO",
    label: "Exceso de pesada",
    descripcion:
      "Porcentaje adicional aplicado sobre la cantidad teórica de cada línea de pesaje no manual, antes de redondear " +
      "(openspec/specs/ficha-tecnica/spec.md, regla R7). Debe estar entre 0 y 100.",
    valorPorDefecto: "0",
    validar: validarExcesoPesadaPorcentaje,
  },
  tolerancia_pesada_porcentaje: {
    clave: "tolerancia_pesada_porcentaje",
    tipo: "NUMERO",
    label: "Tolerancia de pesada",
    descripcion:
      "Desvío máximo, en porcentaje, entre la pesada real y la esperada de cada línea no manual (nunca menor que una " +
      "división de la balanza). Fuera de él se pide la co-firma del Director Técnico (openspec/specs/pesada-real/spec.md). Debe estar entre 0 y 100.",
    valorPorDefecto: "5",
    validar: validarToleranciaPesadaPorcentaje,
  },
  dias_alerta_vencimiento_partida: {
    clave: "dias_alerta_vencimiento_partida",
    tipo: "NUMERO",
    label: "Días de alerta de vencimiento de partidas",
    descripcion:
      "Cantidad de días, contados desde la jornada actual, dentro de los cuales una partida con saldo se muestra " +
      "en la alerta de \"próximas a vencer\". Debe ser un entero mayor que cero.",
    valorPorDefecto: "30",
    validar: validarDiasAlertaVencimientoPartida,
  },
  plazo_firma_dias: {
    clave: "plazo_firma_dias",
    tipo: "NUMERO",
    label: "Plazo de firma del cierre diario",
    descripcion:
      "Cantidad de días corridos desde la fecha de la jornada dentro de los cuales firmar el cierre diario se " +
      "considera en término. En 0 (valor por defecto), solo la firma en la misma " +
      "jornada se considera en término. Debe ser un entero mayor o igual que cero.",
    valorPorDefecto: "0",
    validar: validarPlazoFirmaDias,
  },
  plazo_archivo_comun_anios: {
    clave: "plazo_archivo_comun_anios",
    tipo: "NUMERO",
    label: "Plazo de archivo (recetas comunes)",
    descripcion:
      "Cantidad de años de conservación en archivo físico, contados desde el fin del período del lote, para lotes SIN " +
      "recetas controladas (a confirmar con la normativa de Mendoza). Debe ser un " +
      "entero mayor o igual que uno.",
    valorPorDefecto: "2",
    validar: validarPlazoArchivoAnios,
  },
  plazo_archivo_controladas_anios: {
    clave: "plazo_archivo_controladas_anios",
    tipo: "NUMERO",
    label: "Plazo de archivo (recetas controladas)",
    descripcion:
      "Cantidad de años de conservación en archivo físico, contados desde el fin del período del lote, para lotes con " +
      "al menos una receta controlada (a confirmar con la normativa de Mendoza). Debe " +
      "ser un entero mayor o igual que uno.",
    valorPorDefecto: "3",
    validar: validarPlazoArchivoAnios,
  },
  meses_vencimiento_preparado: {
    clave: "meses_vencimiento_preparado",
    tipo: "NUMERO",
    label: "Meses de vencimiento del preparado",
    descripcion:
      "Cantidad de meses, contados desde la fecha de elaboración, tras los cuales vence un preparado. La fecha se fija al " +
      "confirmar la preparación y se imprime en la etiqueta: cambiar este valor no modifica los preparados ya confirmados. " +
      `Debe ser un entero entre 1 y ${MESES_VENCIMIENTO_PREPARADO_MAX}.`,
    valorPorDefecto: "3",
    validar: validarMesesVencimientoPreparado,
  },
  dias_retiro_vencido: {
    clave: "dias_retiro_vencido",
    tipo: "NUMERO",
    label: "Días para el retiro",
    descripcion:
      "Cantidad de días, desde que la receta queda preparada, tras los cuales un preparado que nadie retiró pasa a " +
      "\"Retiro vencido\" (se puede reactivar si la persona aparece). El cambio se aplica en la próxima corrida diaria: " +
      "bajar el valor puede vencer varias recetas de golpe y subirlo no reactiva las ya vencidas. " +
      `Debe ser un entero entre 0 y ${DIAS_RETIRO_VENCIDO_MAX}; 0 desactiva el vencimiento.`,
    valorPorDefecto: String(DIAS_RETIRO_VENCIDO_DEFAULT),
    validar: validarDiasRetiroVencido,
  },
  dias_relevamiento_inicial: {
    clave: "dias_relevamiento_inicial",
    tipo: "NUMERO",
    label: "Plazo del relevamiento inicial",
    descripcion:
      "Cantidad de días, contados desde el primer cierre diario firmado, durante los cuales se puede cargar existencia " +
      "inicial, salvo que el Director Técnico cierre antes el relevamiento. Si el plazo ya venció, subirlo vuelve a " +
      "habilitar la carga hasta la nueva fecha; un relevamiento cerrado por el DT no se reabre nunca. " +
      `Debe ser un entero entre 1 y ${DIAS_RELEVAMIENTO_INICIAL_MAX} (tres meses).`,
    valorPorDefecto: DIAS_RELEVAMIENTO_INICIAL_DEFAULT,
    validar: validarDiasRelevamientoInicial,
  },
  alicuota_iva_porcentaje: {
    clave: "alicuota_iva_porcentaje",
    tipo: "NUMERO",
    label: "Alícuota de IVA",
    descripcion:
      "Porcentaje de IVA con el que empieza cada costo de proveedor nuevo (se puede cambiar en cada costo) y con el que se " +
      "cotizan las drogas sin costo de proveedor (sus partidas se cargan sin IVA). Cambiarlo no modifica los costos ya cargados " +
      "ni las cotizaciones ya calculadas. Debe estar entre 0 y 100.",
    valorPorDefecto: ALICUOTA_IVA_POR_DEFECTO,
    validar: validarAlicuotaIvaPorcentaje,
  },
  lector_qr_receta: {
    clave: "lector_qr_receta",
    tipo: "OPCION",
    label: "Lector de QR de recetas",
    descripcion:
      "Cómo se escanea el QR de una receta digital en Nueva receta. Cámara: el panel ofrece la cámara del equipo (un " +
      "lector USB también funciona). Lector USB: el panel no muestra la cámara. Es el valor con el que arrancan todos los " +
      "equipos; cada equipo puede cambiarlo para sí en el propio panel.",
    opciones: OPCIONES_LECTOR_QR,
    valorPorDefecto: MODO_LECTOR_QR_POR_DEFECTO,
    validar: validarOpcion(OPCIONES_LECTOR_QR),
  },
};
