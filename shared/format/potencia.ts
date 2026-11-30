import { dec, type Decimal } from "@/shared/decimal";
import { interpretarNumero } from "@/shared/decimal/numero-ingresado";
import { formatNumero } from "./cantidad";

const CIEN = "100";

/** Potencia > 100% represents an extract concentration ratio (e.g. 300% = `3:1`), not chemical purity. */
export function relacionConcentracion(potencia: Decimal | string | null | undefined): string | null {
  if (potencia === null || potencia === undefined || !dec(potencia).greaterThan(CIEN)) return null;
  return `${formatNumero(dec(potencia).dividedBy(CIEN), 2)}:1`;
}

export function valorPotencia(potencia: Decimal | string | null | undefined): string {
  const porcentaje = `${formatNumero(potencia ?? CIEN, 6)} %`;
  const relacion = relacionConcentracion(potencia);
  return relacion === null ? porcentaje : `${relacion} (${porcentaje})`;
}

export function formatPotencia(potencia: Decimal | string | null | undefined): string {
  return `${relacionConcentracion(potencia) === null ? "Pureza" : "Concentración"} ${valorPotencia(potencia)}`;
}

export function relacionConcentracionIngresada(texto: string | null | undefined): string | null {
  if (!texto) return null;
  const numero = interpretarNumero(texto);
  return numero.ok ? relacionConcentracion(numero.valor) : null;
}
