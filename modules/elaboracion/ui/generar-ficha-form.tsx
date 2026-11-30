"use client";

/** No confirmation needed; `generarFichaTecnica` refuses if a live preparación exists. */
import { SimpleForm } from "@/shared/ui/simple-form";
import { generarFichaTecnicaAction } from "./actions";

export interface GenerarFichaFormProps {
  itemRecetaId: string;
  recetaId: string;
  label: string;
}

export function GenerarFichaForm({ itemRecetaId, recetaId, label }: GenerarFichaFormProps) {
  return (
    <SimpleForm
      action={generarFichaTecnicaAction}
      accion="fichas.generar"
      submitLabel={label}
      pendingLabel="Generando…"
      successMessage={(state) => state.message ?? `Ficha versión ${state.version} generada.`}
    >
      <input type="hidden" name="itemRecetaId" value={itemRecetaId} />
      <input type="hidden" name="recetaId" value={recetaId} />
    </SimpleForm>
  );
}
