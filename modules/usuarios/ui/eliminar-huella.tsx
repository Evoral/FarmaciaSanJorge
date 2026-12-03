"use client";

import { eliminarHuellaAction } from "./actions";
import { ReauthAwareForm } from "@/modules/auth/ui/reauth-aware-form";
import { CollapsibleActionCard } from "@/shared/ui/motivo-form";
import { toast } from "@/shared/ui/toast";

export function EliminarHuella({ usuarioId }: { usuarioId: string }) {
  return (
    <CollapsibleActionCard
      label="Eliminar huella"
      helpText="Borra la huella registrada. La persona podrá volver a registrarla desde Mi cuenta. No cierra sus sesiones ni cambia su contraseña."
    >
      {({ close, cancelButton }) => (
        <ReauthAwareForm
          action={eliminarHuellaAction}
          submitLabel="Eliminar huella"
          pendingLabel="Eliminando…"
          onSuccess={(state) => {
            toast(state.message ?? "Huella eliminada.");
            close();
          }}
          extraActions={cancelButton}
        >
          <input type="hidden" name="usuarioId" value={usuarioId} />
        </ReauthAwareForm>
      )}
    </CollapsibleActionCard>
  );
}
