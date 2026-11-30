"use client";

import { SimpleForm } from "@/shared/ui/simple-form";
import { tomarRecetaAction } from "./actions";

export function TomarRecetaForm({ recetaId }: { recetaId: string }) {
  return (
    <SimpleForm
      action={tomarRecetaAction}
      accion="preparaciones.iniciar"
      submitLabel="Tomar receta"
      pendingLabel="Tomando…"
      submitSize="sm"
      layout="inline"
    >
      <input type="hidden" name="recetaId" value={recetaId} />
    </SimpleForm>
  );
}
