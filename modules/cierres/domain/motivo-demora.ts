export const MOTIVO_DEMORA_VALUES = ["AUSENCIA_DT", "FALLA_SISTEMA", "FARMACIA_CERRADA", "OTRO"] as const;

export type MotivoDemoraValue = (typeof MOTIVO_DEMORA_VALUES)[number];

export const MOTIVO_DEMORA_LABELS: Readonly<Record<MotivoDemoraValue, string>> = {
  AUSENCIA_DT: "Ausencia del Director Técnico",
  FALLA_SISTEMA: "Falla del sistema",
  FARMACIA_CERRADA: "Farmacia cerrada",
  OTRO: "Otro (indicar detalle)",
};

export interface ValidarMotivoDemoraInput {
  fueraDeTermino: boolean;
  motivoDemora: MotivoDemoraValue | null;
  motivoDemoraDetalle: string | null;
}

/** App-level pre-check for INV-C18 and the OTRO detalle constraint; the DB (`fsj.cierre_diario_firmar`) remains the authoritative backstop. */
export function validarMotivoDemoraParaFirma(input: ValidarMotivoDemoraInput): { ok: true } | { ok: false; error: string } {
  if (!input.fueraDeTermino) return { ok: true };
  if (!input.motivoDemora) {
    return { ok: false, error: "La firma está fuera de término: indicá el motivo de la demora." };
  }
  if (input.motivoDemora === "OTRO" && !(input.motivoDemoraDetalle ?? "").trim()) {
    return { ok: false, error: 'Indicá el detalle del motivo cuando elegís "Otro".' };
  }
  return { ok: true };
}
