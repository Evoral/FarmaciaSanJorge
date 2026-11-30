export const TIPO_LIBRO_LABELS: Record<string, string> = {
  RECETARIO: "Libro recetario",
  PSICOTROPICO: "Libro contralor de psicotrópicos",
  ESTUPEFACIENTE: "Libro contralor de estupefacientes",
};

export function etiquetaLibro(tipo: string): string {
  return TIPO_LIBRO_LABELS[tipo] ?? tipo;
}

/** First broken asiento number, or `null` when the chain is intact. */
export interface VerificacionLibro {
  libroId: string;
  tipo: "RECETARIO" | "PSICOTROPICO" | "ESTUPEFACIENTE";
  quiebre: string | null;
}
