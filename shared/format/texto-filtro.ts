/**
 * Sanitizes query params echoed into PDF export headers (strips control chars
 * and caps length) so crafted URLs cannot reshape the document header.
 */
const MAX_TEXTO_FILTRO = 60;

export function textoDeFiltro(valor: string | null | undefined): string {
  const limpio = (valor ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  return limpio.length > MAX_TEXTO_FILTRO ? `${limpio.slice(0, MAX_TEXTO_FILTRO)}…` : limpio;
}
