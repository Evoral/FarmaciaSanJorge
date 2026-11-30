"use client";

import { calcularCotizacionAction } from "./actions";
import { SimpleForm } from "@/shared/ui/simple-form";

export interface CalcularCotizacionFormProps {
  itemRecetaId: string;
  recetaId: string;
  label: string;
}

export function CalcularCotizacionForm({ itemRecetaId, recetaId, label }: CalcularCotizacionFormProps) {
  return (
    <SimpleForm action={calcularCotizacionAction} submitLabel={label} pendingLabel="Calculando…">
      <input type="hidden" name="itemRecetaId" value={itemRecetaId} />
      <input type="hidden" name="recetaId" value={recetaId} />
    </SimpleForm>
  );
}
