"use client";

/**
 * "Anular entrega" (openspec/specs/anular-entrega/spec.md): deliberately not styled as a danger action so it is not
 * confused with annulling a receta or asiento (it only returns the receta to /entregas).
 */
import { useState } from "react";
import { SimpleForm } from "@/shared/ui/simple-form";
import { CollapsibleActionCard, MotivoField } from "@/shared/ui/motivo-form";
import { PagoSwitch } from "@/modules/recetas/ui/pago-switch";
import { anularEntregaAction } from "./actions";

export interface AnularEntregaFormProps {
  recetaId: string;
  pagada: boolean;
}

export function AnularEntregaForm({ recetaId, pagada }: AnularEntregaFormProps) {
  const [siguePagada, setSiguePagada] = useState(pagada);

  return (
    <CollapsibleActionCard
      label="Anular entrega"
      helpText="Si se marcó como entregada por error, la receta vuelve a la lista de Entregas. No cambia nada en el libro recetario ni en el stock."
    >
      {({ close, cancelButton }) => (
        <SimpleForm
          action={anularEntregaAction}
          submitLabel="Anular entrega"
          pendingLabel="Anulando…"
          onSuccess={close}
          extraActions={cancelButton}
        >
          <input type="hidden" name="recetaId" value={recetaId} />
          <input type="hidden" name="marcarImpaga" value={pagada && !siguePagada ? "on" : ""} />
          <MotivoField />
          {pagada ? <PagoSwitch pago={{ pagada: siguePagada, onChange: setSiguePagada, disabled: false }} className="" /> : null}
        </SimpleForm>
      )}
    </CollapsibleActionCard>
  );
}
