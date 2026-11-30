"use client";

/** Repartidor selector for an envío awaiting firma (openspec/specs/envios-repartidores/spec.md E5/E7). */
import { useState } from "react";
import { SimpleForm } from "@/shared/ui/simple-form";
import { Combobox, type ComboboxOption } from "@/shared/ui/combobox";
import { buscarRepartidoresParaCombobox } from "@/modules/repartidores/ui/repartidor-search";
import type { EntregaActionState } from "./action-state";

/** E3: only active repartidores can be assigned. */
const buscarRepartidoresActivos = buscarRepartidoresParaCombobox(true);

export interface CambiarRepartidorFormProps {
  action: (prevState: EntregaActionState, formData: FormData) => Promise<EntregaActionState>;
  recetaId: string;
  repartidorActualId: string | null;
  asignacion: boolean;
  onSuccess?: () => void;
  onCancel: () => void;
}

export function CambiarRepartidorForm({ action, recetaId, repartidorActualId, asignacion, onSuccess, onCancel }: CambiarRepartidorFormProps) {
  const [repartidor, setRepartidor] = useState<ComboboxOption | null>(null);
  const sinCambio = repartidor !== null && repartidor.value === repartidorActualId;

  return (
    <SimpleForm
      action={action}
      submitLabel={asignacion ? "Asignar repartidor" : "Guardar repartidor"}
      pendingLabel="Guardando…"
      submitVariant="secondary"
      onSuccess={onSuccess}
      submitDisabled={repartidor === null || sinCambio}
      submitDisabledReason={sinCambio ? "El envío ya tiene asignado a ese repartidor." : "Elija el repartidor que lleva el envío."}
      extraActions={
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancelar
        </button>
      }
    >
      <input type="hidden" name="recetaId" value={recetaId} />
      <Combobox
        label="Repartidor"
        placeholder="Buscar repartidor por nombre o teléfono"
        name="repartidorId"
        search={buscarRepartidoresActivos}
        value={repartidor}
        onChange={setRepartidor}
      />
    </SimpleForm>
  );
}
