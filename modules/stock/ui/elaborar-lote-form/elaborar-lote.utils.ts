import { dec } from "@/shared/decimal";
import { interpretarNumero } from "@/shared/decimal/numero-ingresado";
import { formatNumero } from "@/shared/format/cantidad";
import { aUnidadDeFormulario, simboloEnFormulario } from "../../domain/elaboracion-lote";

export function cantidadValida(texto: string | undefined): string | null {
  if (!texto || texto.trim() === "") return null;
  const numero = interpretarNumero(texto);
  return numero.ok && dec(numero.valor).greaterThan(0) ? numero.valor : null;
}

export function textoEnFormulario(valorBase: string, simbolo: string): string {
  return `${formatNumero(aUnidadDeFormulario(valorBase, simbolo))} ${simboloEnFormulario(simbolo)}`;
}
