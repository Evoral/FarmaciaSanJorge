/**
 * Expiry date calculation using plain YYYY-MM-DD integer arithmetic (no JS `Date`, independent of server timezone).
 * The computed date is snapshotted on `preparacion.fecha_vencimiento` at confirmation.
 */

export const MESES_VENCIMIENTO_PREPARADO_DEFAULT = 3;

/** Upper bound (5 years), also enforced by admin validator so a value outside the app cannot overflow Postgres `date`. */
export const MESES_VENCIMIENTO_PREPARADO_MAX = 60;

const FECHA_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

function esBisiesto(anio: number): boolean {
  return (anio % 4 === 0 && anio % 100 !== 0) || anio % 400 === 0;
}

function diasDelMes(anio: number, mes: number): number {
  if (mes === 2) return esBisiesto(anio) ? 29 : 28;
  return [4, 6, 9, 11].includes(mes) ? 30 : 31;
}

function dosDigitos(n: number): string {
  return String(n).padStart(2, "0");
}

/** Adds `meses` calendar months, clamping to the target month's last day (e.g. Jan 31 + 1 -> Feb 28). */
export function calcularVencimientoPreparado(fechaElaboracion: string, meses: number): string {
  const match = FECHA_ISO.exec(fechaElaboracion);
  if (!match) throw new RangeError(`Fecha de elaboración inválida: "${fechaElaboracion}" (se esperaba YYYY-MM-DD).`);
  const anio = Number(match[1]);
  const mes = Number(match[2]);
  const dia = Number(match[3]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > diasDelMes(anio, mes)) {
    throw new RangeError(`Fecha de elaboración inválida: "${fechaElaboracion}".`);
  }
  if (!Number.isInteger(meses) || meses < 1) {
    throw new RangeError(`Los meses de vencimiento deben ser un entero mayor o igual que 1 (recibido: ${meses}).`);
  }

  const mesesTotales = anio * 12 + (mes - 1) + meses;
  const anioDestino = Math.floor(mesesTotales / 12);
  const mesDestino = (mesesTotales % 12) + 1;
  const diaDestino = Math.min(dia, diasDelMes(anioDestino, mesDestino));
  return `${String(anioDestino).padStart(4, "0")}-${dosDigitos(mesDestino)}-${dosDigitos(diaDestino)}`;
}

/**
 * Regulatory day limits for aqueous preparados without a monograph (openspec/specs/vencimiento-preparado/spec.md R9-R14);
 * constants so a farmacia cannot lengthen them.
 */
export const TIPOS_VENCIMIENTO_PREPARADO = ["ESTANDAR", "ACUOSA_CON_CONSERVANTE", "ACUOSA_SIN_CONSERVANTE"] as const;

export type TipoVencimientoPreparado = (typeof TIPOS_VENCIMIENTO_PREPARADO)[number];

export const TIPO_VENCIMIENTO_DEFAULT: TipoVencimientoPreparado = "ESTANDAR";

export const DIAS_POR_TIPO_VENCIMIENTO: Readonly<Record<Exclude<TipoVencimientoPreparado, "ESTANDAR">, number>> = {
  ACUOSA_CON_CONSERVANTE: 35,
  ACUOSA_SIN_CONSERVANTE: 14,
};

export function etiquetaTipoVencimiento(tipo: TipoVencimientoPreparado, mesesEstandar: number): string {
  if (tipo === "ESTANDAR") return `Estándar (${mesesEstandar} ${mesesEstandar === 1 ? "mes" : "meses"})`;
  const dias = DIAS_POR_TIPO_VENCIMIENTO[tipo];
  return tipo === "ACUOSA_CON_CONSERVANTE" ? `Acuosa con conservantes (${dias} días)` : `Acuosa sin conservantes (${dias} días)`;
}

/** Day-counted tipos print the full DD/MM/YY date on the etiqueta (R12). */
export function esTipoVencimientoEnDias(tipo: TipoVencimientoPreparado | null): boolean {
  return tipo !== null && tipo !== "ESTANDAR";
}

export function sumarDias(fechaElaboracion: string, dias: number): string {
  const match = FECHA_ISO.exec(fechaElaboracion);
  if (!match) throw new RangeError(`Fecha de elaboración inválida: "${fechaElaboracion}" (se esperaba YYYY-MM-DD).`);
  let anio = Number(match[1]);
  let mes = Number(match[2]);
  let dia = Number(match[3]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > diasDelMes(anio, mes)) {
    throw new RangeError(`Fecha de elaboración inválida: "${fechaElaboracion}".`);
  }
  if (!Number.isInteger(dias) || dias < 1) {
    throw new RangeError(`Los días de vencimiento deben ser un entero mayor o igual que 1 (recibido: ${dias}).`);
  }

  dia += dias;
  while (dia > diasDelMes(anio, mes)) {
    dia -= diasDelMes(anio, mes);
    mes += 1;
    if (mes > 12) {
      mes = 1;
      anio += 1;
    }
  }
  return `${String(anio).padStart(4, "0")}-${dosDigitos(mes)}-${dosDigitos(dia)}`;
}

export function calcularVencimientoPorTipo(fechaElaboracion: string, tipo: TipoVencimientoPreparado, mesesEstandar: number): string {
  return tipo === "ESTANDAR" ? calcularVencimientoPreparado(fechaElaboracion, mesesEstandar) : sumarDias(fechaElaboracion, DIAS_POR_TIPO_VENCIMIENTO[tipo]);
}

export function parseMesesVencimientoPreparado(raw: string | null | undefined): number {
  if (raw === null || raw === undefined) return MESES_VENCIMIENTO_PREPARADO_DEFAULT;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return MESES_VENCIMIENTO_PREPARADO_DEFAULT;
  const meses = Number(trimmed);
  return Number.isSafeInteger(meses) && meses >= 1 && meses <= MESES_VENCIMIENTO_PREPARADO_MAX ? meses : MESES_VENCIMIENTO_PREPARADO_DEFAULT;
}
