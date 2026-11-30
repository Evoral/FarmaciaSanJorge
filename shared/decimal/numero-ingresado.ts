/**
 * Pure parser for user-typed es-AR numbers (openspec/specs/numeros-ingresados/spec.md).
 * `new Decimal("1.500")` would silently read thousands as 1.5 (a 1000x error),
 * so `interpretarNumero` accepts comma decimals, dot+comma thousands, or
 * unambiguous dot decimals, and refuses ambiguous dot-thousands like `"1.500"`.
 */
import { Decimal } from "decimal.js";

export type NumeroIngresado = { ok: true; valor: string } | { ok: false; mensaje: string };

export const AYUDA_NUMERO = "Usá coma para los decimales (1,5) y no separes los miles (1500).";

const SIN_SEPARADOR = /^\d+$/;
const COMA_DECIMAL = /^\d*,\d+$/;
const MILES_Y_COMA = /^\d{1,3}(\.\d{3})+,\d+$/;
const PUNTO_COMO_MILES = /^\d{1,3}(\.\d{3})+$/;
const PUNTO_DECIMAL = /^\d*\.\d+$/;

export function interpretarNumero(texto: string): NumeroIngresado {
  const limpio = texto.replace(/[\s ]/g, "");
  if (limpio.length === 0) return { ok: false, mensaje: "Este campo no puede estar vacío." };
  const signo = limpio.startsWith("-") ? "-" : "";
  const cuerpo = signo ? limpio.slice(1) : limpio;

  if (SIN_SEPARADOR.test(cuerpo)) return { ok: true, valor: signo + cuerpo };
  if (COMA_DECIMAL.test(cuerpo)) return { ok: true, valor: signo + (cuerpo.startsWith(",") ? "0" : "") + cuerpo.replace(",", ".") };
  if (MILES_Y_COMA.test(cuerpo)) return { ok: true, valor: signo + cuerpo.replace(/\./g, "").replace(",", ".") };
  // "0.500" can not be thousands (no number starts with a 0 group): a decimal point.
  if (PUNTO_COMO_MILES.test(cuerpo) && !cuerpo.startsWith("0")) {
    const miles = cuerpo.replace(/\./g, "");
    const partes = cuerpo.split(".");
    // The decimal reading without trailing zeros: "1.500" -> "1,5", "12.000" -> "12".
    const fraccion = partes.length === 2 ? partes[1]!.replace(/0+$/, "") : "";
    const decimal = partes.length === 2 ? (fraccion ? `${partes[0]},${fraccion}` : partes[0]!) : null;
    return {
      ok: false,
      mensaje: decimal
        ? `"${texto.trim()}" es ambiguo: escribí ${signo}${miles} (sin punto) o ${signo}${decimal}${decimal.includes(",") ? " (con coma)" : ""}.`
        : `"${texto.trim()}" parece tener puntos de miles: escribí ${signo}${miles}.`,
    };
  }
  if (PUNTO_DECIMAL.test(cuerpo)) return { ok: true, valor: signo + (cuerpo.startsWith(".") ? "0" : "") + cuerpo };
  return { ok: false, mensaje: `"${texto.trim()}" no es un número válido. ${AYUDA_NUMERO}` };
}

export function numeroONull(texto: string | null | undefined): string | null {
  if (texto == null) return null;
  const resultado = interpretarNumero(texto);
  return resultado.ok ? resultado.valor : null;
}

/** Formats a stored `Decimal` string as comma-decimal prefill so untouched edit forms never trip ambiguity checks. */
export function numeroParaInput(valor: string | number | null | undefined): string {
  if (valor == null || valor === "") return "";
  let texto = String(valor);
  // A Decimal prints tiny/huge values in exponent notation ("1e-7"): expand it.
  if (/e/i.test(texto)) {
    try {
      texto = new Decimal(texto).toFixed();
    } catch {
      return texto;
    }
  }
  return texto.replace(".", ",");
}
