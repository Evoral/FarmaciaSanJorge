"use client";

import { SimpleForm } from "@/shared/ui/simple-form";
import { cambiarEstadoRepartidorAction } from "./actions";

export interface RepartidorEstadoAccionesProps {
  id: string;
  activo: boolean;
}

export function RepartidorEstadoAcciones({ id, activo }: RepartidorEstadoAccionesProps) {
  return (
    <SimpleForm
      action={cambiarEstadoRepartidorAction}
      submitLabel={activo ? "Desactivar" : "Activar"}
      pendingLabel={activo ? "Desactivando…" : "Activando…"}
      submitVariant={activo ? "danger" : undefined}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="activo" value={activo ? "false" : "true"} />
    </SimpleForm>
  );
}
