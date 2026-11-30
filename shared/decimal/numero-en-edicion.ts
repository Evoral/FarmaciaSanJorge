/**
 * Pure display-only thousands grouping while a number is being typed in
 * `shared/ui/numero-input.tsx`. Grouping dots are stripped before submit
 * (`quitarMiles`) so `interpretarNumero` reads the ungrouped value.
 */
import { interpretarNumero } from "./numero-ingresado";

const EN_EDICION = /^-?[\d.]*(,\d*)?$/;

function sinEspacios(texto: string): string {
  return texto.replace(/[\s ]/g, "");
}

export function esNumeroEnEdicion(texto: string): boolean {
  return EN_EDICION.test(sinEspacios(texto));
}

export function agruparMiles(texto: string): string {
  const limpio = sinEspacios(texto);
  if (!EN_EDICION.test(limpio)) return texto;
  const signo = limpio.startsWith("-") ? "-" : "";
  const coma = limpio.indexOf(",");
  const entero = (coma < 0 ? limpio.slice(signo.length) : limpio.slice(signo.length, coma)).replace(/\./g, "");
  const decimales = coma < 0 ? "" : limpio.slice(coma);
  return signo + entero.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + decimales;
}

export function quitarMiles(texto: string): string {
  const limpio = sinEspacios(texto);
  return EN_EDICION.test(limpio) ? limpio.replace(/\./g, "") : texto;
}

/** Converts external canonical values (`"1.5"`) to es-AR grouped display (`"1,5"`). */
export function numeroParaEdicion(valor: string | null | undefined): string {
  const texto = valor ?? "";
  if (texto.includes(",") || (texto.match(/\./g)?.length ?? 0) !== 1) return agruparMiles(texto);
  const conComa = texto.replace(".", ",");
  return EN_EDICION.test(sinEspacios(conComa)) ? agruparMiles(conComa) : texto;
}

/** Normalizes pasted text via `interpretarNumero` to comma decimals without grouping dots. */
export function textoPegado(texto: string): string {
  const numero = interpretarNumero(texto);
  return numero.ok ? numero.valor.replace(".", ",") : sinEspacios(texto);
}

export function significativosAntes(texto: string, posicion: number): number {
  let cuenta = 0;
  for (let i = 0; i < Math.min(posicion, texto.length); i++) if (texto[i] !== ".") cuenta++;
  return cuenta;
}

export function posicionTrasSignificativos(texto: string, significativos: number): number {
  if (significativos <= 0) return 0;
  let cuenta = 0;
  for (let i = 0; i < texto.length; i++) {
    if (texto[i] !== ".") cuenta++;
    if (cuenta === significativos) return i + 1;
  }
  return texto.length;
}
