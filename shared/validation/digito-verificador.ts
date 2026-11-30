/**
 * AFIP modulo-11 check digit for 11-digit CUIT/CUIL; a remainder-derived
 * 10 has no valid digit and is rejected.
 */
const MULTIPLICADORES = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2] as const;

export function digitoVerificadorAfipValido(digits11: string): boolean {
  if (!/^[0-9]{11}$/.test(digits11)) return false;

  const primeros10 = digits11.slice(0, 10);
  const verificadorActual = Number(digits11[10]);

  const suma = primeros10.split("").reduce((acc, digit, index) => acc + Number(digit) * MULTIPLICADORES[index], 0);
  const resto = suma % 11;
  let verificadorEsperado = 11 - resto;
  if (verificadorEsperado === 11) verificadorEsperado = 0;
  if (verificadorEsperado === 10) return false;

  return verificadorEsperado === verificadorActual;
}
