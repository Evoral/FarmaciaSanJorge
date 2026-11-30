import { dec, type Decimal } from "@/shared/decimal";
import { interpretarNumero } from "@/shared/decimal/numero-ingresado";
import { formatNumero } from "./cantidad";

const CIEN = "100";

/**
 * A potencia above 100 % is a concentration ratio (a dry extract, or a lot stronger than a droga registered as a
 * dilution), not a chemical purity, which never exceeds 100 %: 300 % means 1 g of the lot carries 3 g of the prescribed
 * droga, read by pharmacists as "3:1".
 */
export function relacionConcentracion(potencia: Decimal | string | null | undefined): string | null {
  if (potencia === null || potencia === undefined || !dec(potencia).greaterThan(CIEN)) return null;
  return `${formatNumero(dec(potencia).dividedBy(CIEN), 2)}:1`;
}

/** "98 %" for a purity, "3:1 (300 %)" for an extract; `null` = 100 %. For a cell or badge that already says "Pureza". */
export function valorPotencia(potencia: Decimal | string | null | undefined): string {
  const porcentaje = `${formatNumero(potencia ?? CIEN, 6)} %`;
  const relacion = relacionConcentracion(potencia);
  return relacion === null ? porcentaje : `${relacion} (${porcentaje})`;
}

/** "Pureza 98 %" or "Concentración 3:1 (300 %)"; `null` = "Pureza 100 %". */
export function formatPotencia(potencia: Decimal | string | null | undefined): string {
  return `${relacionConcentracion(potencia) === null ? "Pureza" : "Concentración"} ${valorPotencia(potencia)}`;
}

/** The extract ratio of a potencia as the user is typing it ("300" -> "3:1"), `null` when it is not a number above 100. */
export function relacionConcentracionIngresada(texto: string | null | undefined): string | null {
  if (!texto) return null;
  const numero = interpretarNumero(texto);
  return numero.ok ? relacionConcentracion(numero.valor) : null;
}
