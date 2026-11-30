"use server";

import { designarDirectorTecnico } from "@/modules/directores-tecnicos/application/designar-director-tecnico";
import { StepUpRequiredError } from "@/shared/errors";
import { actionError } from "@/shared/ui/action-error";
import { CARACTERES_DESIGNACION } from "@/modules/directores-tecnicos/domain/designacion";

export interface DesignarDirectorTecnicoFormState {
  status: "idle" | "error" | "reauth-required" | "success";
  message: string | null;
  fields?: string[];
  designacionId?: string;
}

export async function designarDirectorTecnicoAction(
  _prevState: DesignarDirectorTecnicoFormState,
  formData: FormData,
): Promise<DesignarDirectorTecnicoFormState> {
  // Passed through raw so an unknown/tampered value fails zod validation instead of coercing into "TITULAR".
  const caracterRaw = String(formData.get("caracter") ?? "");

  try {
    const result = await designarDirectorTecnico({
      usuarioId: String(formData.get("usuarioId") ?? ""),
      // TypeScript cast at FormData boundary; `designarDirectorTecnico` validates via zod.
      caracter: caracterRaw as (typeof CARACTERES_DESIGNACION)[number],
      matricula: String(formData.get("matricula") ?? ""),
      expedienteDesignacion: String(formData.get("expedienteDesignacion") ?? "").trim() || undefined,
      vigenteDesde: String(formData.get("vigenteDesde") ?? ""),
    });
    return { status: "success", message: null, designacionId: result.designacionId };
  } catch (error) {
    if (error instanceof StepUpRequiredError) {
      return { status: "reauth-required", message: null };
    }
    return actionError(error, "No se pudo registrar la designación.");
  }
}
