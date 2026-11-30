/**
 * Must match DB constraint `consulta_ayuda_resultado_check` on `fsj.consulta_ayuda`.
 */
export const RESULTADOS_CONSULTA = [
  "respondida",
  "fuera_de_opciones",
  "error",
] as const;

export type ResultadoConsulta = (typeof RESULTADOS_CONSULTA)[number];
