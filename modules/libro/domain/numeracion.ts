/**
 * Initial numbering of a libro (INV-L26, openspec/specs/libro-recetario-y-contralor/spec.md "Numeración inicial"):
 * starts at 1 or continues the physical book, and can change until the first signed cierre covering its asientos.
 */

/** Upper bound for the first number: far above any physical book, and safely inside a bigint. */
export const NUMERO_INICIAL_MAXIMO = BigInt(999_999_999);

export function parseNumeroInicial(raw: string): bigint | null {
  const texto = raw.trim();
  if (!/^\d{1,12}$/.test(texto)) return null;
  const numero = BigInt(texto);
  return numero >= BigInt(1) && numero <= NUMERO_INICIAL_MAXIMO ? numero : null;
}

export function rangoRenumerado(input: { actual: string; nuevo: bigint; primero: string; ultimo: string }): { desde: string; hasta: string } {
  const delta = input.nuevo - BigInt(input.actual);
  return { desde: (BigInt(input.primero) + delta).toString(), hasta: (BigInt(input.ultimo) + delta).toString() };
}
