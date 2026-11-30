/**
 * openspec/specs/libro-recetario-y-contralor/spec.md §1: an asiento with a rectificativo
 * shows as "sin efecto", even though in the DB `estado` stays VIGENTE (rectificativo requires
 * a signed jornada and anulación requires an unsigned one, so they are mutually exclusive).
 */

export type EstadoVisualAsiento =
  | { kind: "VIGENTE" }
  | { kind: "ANULADO"; motivo: string; anuladoPorNombre: string; autorizadoPorNombre: string; anuladoEn: Date }
  | { kind: "SIN_EFECTO"; rectificativoNumeroCorrelativo: string };

export interface ResolverEstadoVisualInput {
  estado: "VIGENTE" | "ANULADO";
  anulacion: { motivo: string; anuladoPorNombre: string; autorizadoPorNombre: string; anuladoEn: Date } | null;
  rectificativoNumeroCorrelativo: string | null;
}

export function resolverEstadoVisualAsiento(input: ResolverEstadoVisualInput): EstadoVisualAsiento {
  if (input.estado === "ANULADO" && input.anulacion) {
    return { kind: "ANULADO", ...input.anulacion };
  }
  if (input.rectificativoNumeroCorrelativo !== null) {
    return { kind: "SIN_EFECTO", rectificativoNumeroCorrelativo: input.rectificativoNumeroCorrelativo };
  }
  return { kind: "VIGENTE" };
}

export function etiquetaEstadoVisual(estado: EstadoVisualAsiento): string {
  switch (estado.kind) {
    case "VIGENTE":
      return "Vigente";
    case "ANULADO":
      return "Anulado";
    case "SIN_EFECTO":
      return `Sin efecto por asiento Nº ${estado.rectificativoNumeroCorrelativo}`;
  }
}
