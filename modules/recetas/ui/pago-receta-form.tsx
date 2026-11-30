"use client";

/** Detail-page payment toggle (openspec/specs/pago-receta/spec.md): optimistic update; server sets `pagadaEn`/`pagadaPorId`. */
import { useOptimistic, useState, useTransition } from "react";
import { FormMessage } from "@/shared/ui/form-parts";
import { marcarPagoRecetaAction } from "./actions";
import { IDLE_STATE } from "./action-state";
import { PagoSwitch } from "./pago-switch";

export interface PagoRecetaFormProps {
  recetaId: string;
  pagada: boolean;
  /** `false` for ENTREGADA recetas: once paid, cannot be unmarked. */
  puedeDesmarcar: boolean;
}

export function PagoRecetaForm({ recetaId, pagada, puedeDesmarcar }: PagoRecetaFormProps) {
  const [pagadaVisible, setPagadaVisible] = useOptimistic(pagada);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function cambiar(nueva: boolean) {
    setError(null);
    startTransition(async () => {
      setPagadaVisible(nueva);
      const formData = new FormData();
      formData.set("id", recetaId);
      formData.set("pagada", String(nueva));
      // revalidatePath in the action refreshes the page within this transition, so `pagada` arrives updated.
      const state = await marcarPagoRecetaAction(IDLE_STATE, formData);
      if (state.status === "error") setError(state.message);
    });
  }

  return (
    <div className="flex flex-col gap-2" aria-busy={isPending}>
      <PagoSwitch pago={{ pagada: pagadaVisible, onChange: cambiar, disabled: isPending || (pagadaVisible && !puedeDesmarcar) }} className="" />
      {pagada && !puedeDesmarcar ? <p className="text-xs text-zinc-500">La receta ya fue entregada: no se puede marcar como impaga.</p> : null}
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
    </div>
  );
}
