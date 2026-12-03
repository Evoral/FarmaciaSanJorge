"use client";

import { METODOS } from "@/modules/auth/domain/verificacion/catalogo";
import type { MetodoVerificacion } from "@/modules/auth/domain/verificacion/metodo";
import { ReauthAwareForm } from "@/modules/auth/ui/reauth-aware-form";
import { CollapsibleActionCard } from "@/shared/ui/motivo-form";
import { toast } from "@/shared/ui/toast";
import { eliminarCredencialOperadorAction } from "./actions";

export function EliminarCredencialOperador({ usuarioId, metodo }: { usuarioId: string; metodo: MetodoVerificacion }) {
  const etiqueta = METODOS[metodo].etiqueta;
  const etiquetaLower = etiqueta.toLowerCase();

  return (
    <CollapsibleActionCard
      label={`Eliminar ${etiquetaLower}`}
      helpText={`Borra la ${etiquetaLower} registrada. La persona podrá volver a registrarla desde Mi cuenta. No cierra sus sesiones ni cambia su contraseña.`}
    >
      {({ close, cancelButton }) => (
        <ReauthAwareForm
          action={eliminarCredencialOperadorAction}
          submitLabel={`Eliminar ${etiquetaLower}`}
          pendingLabel="Eliminando…"
          onSuccess={(state) => {
            toast(state.message ?? `${etiqueta} eliminada.`);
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
