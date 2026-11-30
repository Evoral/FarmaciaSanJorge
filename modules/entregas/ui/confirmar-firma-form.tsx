"use client";

/** "Confirmar firma recibida": requires payment before moving the envío to ENTREGADA (openspec/specs/pago-receta/spec.md P4). */
import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import { SimpleForm } from "@/shared/ui/simple-form";
import { PagoSwitch } from "@/modules/recetas/ui/pago-switch";
import type { EntregaActionState } from "./action-state";

export interface ConfirmarFirmaFormProps {
  action: (prevState: EntregaActionState, formData: FormData) => Promise<EntregaActionState>;
  recetaId: string;
  pagada: boolean;
  onSuccess?: () => void;
}

export function ConfirmarFirmaForm({ action, recetaId, pagada, onSuccess }: ConfirmarFirmaFormProps) {
  const [pagarAhora, setPagarAhora] = useState(false);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[0.8125rem] leading-relaxed text-zinc-600">Al confirmar el retorno del envío, la receta pasa a Entregada.</p>
      <SimpleForm
        action={action}
        submitLabel="Confirmar retorno"
        pendingLabel="Confirmando…"
        onSuccess={onSuccess}
        submitDisabled={!pagada && !pagarAhora}
        submitDisabledReason="Para entregarla, marcá la receta como pagada."
      >
        <input type="hidden" name="recetaId" value={recetaId} />
        {pagada ? (
          <PagoSwitch pago={{ pagada: true, onChange: () => {}, disabled: true }} className="" />
        ) : (
          <div className="flex flex-col gap-2">
            <div role="note" className="alert alert-warn">
              <TriangleAlert aria-hidden />
              <p>
                <strong className="font-semibold">Receta impaga.</strong> Para entregarla tiene que quedar pagada.
              </p>
            </div>
            <PagoSwitch pago={{ pagada: pagarAhora, onChange: setPagarAhora, disabled: false, name: "pagada" }} className="" />
          </div>
        )}
      </SimpleForm>
    </div>
  );
}
