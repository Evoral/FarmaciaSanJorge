"use client";

/** Dispatches confirmation via toast so it does not float text under the header buttons. */
import { SimpleForm } from "@/shared/ui/simple-form";
import { toast } from "@/shared/ui/toast";
import { actualizarPlazosAction } from "./actions";

export function ActualizarPlazosButton() {
  return (
    <SimpleForm
      action={actualizarPlazosAction}
      submitLabel="Actualizar plazos"
      pendingLabel="Actualizando…"
      submitVariant="secondary"
      layout="inline"
      successMessage={() => undefined}
      onSuccess={(state) => {
        if (state.message) toast(state.message);
      }}
    />
  );
}
