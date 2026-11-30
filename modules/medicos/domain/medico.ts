/**
 * Matrícula uniqueness among vigentes is per (jurisdicción, matrícula) via `uq_medico_matricula_vigente`
 * (openspec/specs/importacion-receta-pdf/spec.md). `matriculaString` normalizes before comparison/storage;
 * there is deliberately no DB CHECK so DB tests can verify raw constraint behavior.
 */
import { z } from "zod";
import { nonEmptyString } from "@/shared/validation";

export type JurisdiccionMatricula = "NACIONAL" | "PROVINCIAL";

export const JURISDICCIONES_MATRICULA = ["PROVINCIAL", "NACIONAL"] as const satisfies readonly JurisdiccionMatricula[];

export const JURISDICCION_MATRICULA_LABELS: Readonly<Record<JurisdiccionMatricula, string>> = {
  PROVINCIAL: "Provincial",
  NACIONAL: "Nacional",
};

export function formatMatricula(jurisdiccion: JurisdiccionMatricula, matricula: string): string {
  return `${jurisdiccion === "NACIONAL" ? "MN" : "MP"} ${matricula}`;
}

export const jurisdiccionMatricula = z.enum(JURISDICCIONES_MATRICULA, "Elegí la jurisdicción de la matrícula (provincial o nacional).");

function normalizarMatricula(matricula: string): string {
  return matricula.trim().replace(/\s+/g, " ").toUpperCase();
}

export const matriculaString = nonEmptyString.transform(normalizarMatricula);

export { normalizarMatricula };
