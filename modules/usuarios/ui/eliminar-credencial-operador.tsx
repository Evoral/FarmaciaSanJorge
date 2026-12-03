"use client";

import { descripcionDeCredencial, type MetodoConCredencial } from "@/modules/auth/domain/verificacion/catalogo";
import { enrolamientoDe } from "@/modules/auth/ui/verificacion/registro";
import { ReauthAwareForm } from "@/modules/auth/ui/reauth-aware-form";
import { CollapsibleActionCard } from "@/shared/ui/motivo-form";
import { toast } from "@/shared/ui/toast";
import { eliminarCredencialOperadorAction } from "./actions";

export function EliminarCredencialOperador({ usuarioId, metodo }: { usuarioId: string; metodo: MetodoConCredencial }) {
  const { sustantivo, eliminada } = descripcionDeCredencial(metodo).textos;

  return (
    <CollapsibleActionCard
      label={`Eliminar ${sustantivo}`}
      helpText={enrolamientoDe(metodo).ayudaEliminar}
    >
      {({ close, cancelButton }) => (
        <ReauthAwareForm
          action={eliminarCredencialOperadorAction}
          submitLabel={`Eliminar ${sustantivo}`}
          pendingLabel="Eliminando…"
          onSuccess={(state) => {
            toast(state.message ?? eliminada);
            close();
          }}
          extraActions={cancelButton}
        >
          <input type="hidden" name="usuarioId" value={usuarioId} />
          <input type="hidden" name="metodo" value={metodo} />
        </ReauthAwareForm>
      )}
    </CollapsibleActionCard>
  );
}
