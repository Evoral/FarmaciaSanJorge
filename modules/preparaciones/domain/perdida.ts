/**
 * Ajuste motivos allowed when registering a loss on a reserved ítem (openspec/specs/reserva-stock-preparacion/spec.md).
 */
export const MOTIVOS_PERDIDA = ["ROTURA", "DERRAME"] as const;

export type MotivoPerdida = (typeof MOTIVOS_PERDIDA)[number];
