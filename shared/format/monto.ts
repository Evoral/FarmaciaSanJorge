/**
 * Display-only es-AR money formatting (`1.234,56`) using `decimal.js`
 * (never IEEE-754 floats). Never feeds a stored value.
 */
import { dec } from "@/shared/decimal";

function agruparEsAr(entero: string, fraccion: string): string {
  const signo = entero.startsWith("-") ? "-" : "";
  const digitos = signo ? entero.slice(1) : entero;
  return `${signo}${digitos.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${fraccion}`;
}

export function formatearMonto(valor: string): string {
  const [entero, fraccion] = dec(valor).toFixed(2).split(".");
  return agruparEsAr(entero!, fraccion!);
}

/** Unit costs/prices are stored per base unit and can be < 0.01; expands up to 6 decimals so non-zero never reads as `0,00`. */
export function formatearCostoUnitario(valor: string): string {
  const numero = dec(valor);
  // A non-zero cost that still rounds to zero at 6 decimals must not read as free.
  if (!numero.isZero() && dec(numero.toFixed(6)).isZero()) return numero.isNegative() ? "> -0,000001" : "< 0,000001";
  let decimales = 2;
  while (decimales < 6 && !numero.isZero() && dec(numero.toFixed(decimales)).isZero()) decimales++;
  const [entero, fraccion] = numero.toFixed(decimales).split(".");
  return agruparEsAr(entero!, fraccion!);
}
