/**
 * Global unit catalog (no `tenant_id`); DB (`fsj.convertir`, triggers, partial unique index on `es_base`) enforces `INV-M01..M04`.
 * Only the `tipo_magnitud` values seeded in the DB are offered here.
 */
export const TIPOS_MAGNITUD = ["MASA", "VOLUMEN", "UNIDADES", "ACTIVIDAD"] as const;
export type TipoMagnitud = (typeof TIPOS_MAGNITUD)[number];

const TIPOS_MAGNITUD_SET: ReadonlySet<string> = new Set(TIPOS_MAGNITUD);

export function esTipoMagnitud(value: string): value is TipoMagnitud {
  return TIPOS_MAGNITUD_SET.has(value);
}

export const TIPO_MAGNITUD_LABELS: Record<TipoMagnitud, string> = {
  MASA: "Masa",
  VOLUMEN: "Volumen",
  UNIDADES: "Unidades",
  ACTIVIDAD: "Actividad",
};

/**
 * UX pre-check mirroring `unidad_medida_base_factor_check` (`NOT es_base OR factor_a_base = 1`).
 * Takes a structural `{ equals }` to keep the domain layer dependency-free.
 */
export function esBaseValido(esBase: boolean, factorABase: { equals(value: number): boolean }): boolean {
  return !esBase || factorABase.equals(1);
}
