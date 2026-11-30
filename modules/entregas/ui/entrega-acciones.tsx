"use client";

/**
 * Delivery actions by receta estado. Successful actions close the route dialog, except "Reactivar" which keeps it open
 * so the now-PREPARADA receta can be delivered immediately.
 */
import { useState } from "react";
import { Lock } from "lucide-react";
import { ESTADO_RECETA_LABELS } from "@/shared/labels/enum-labels";
import { useRouteDialogClose } from "@/shared/ui/route-dialog";
import { ToneBadge } from "@/shared/ui/status-badge";
import { puedeCambiarRepartidor, puedeConfirmarFirmaRecibida, puedeRegistrarEntrega } from "../domain/entrega";
import type { EstadoReceta } from "@/modules/recetas/domain/receta";
import type { EntregaActionState } from "./action-state";
import type { RetiroVencidoEstado } from "../application/get-entrega-estado";
import { cambiarRepartidorAction, confirmarFirmaRecibidaAction, reactivarRecetaAction, registrarEntregaAction } from "./actions";
import { ConfirmarFirmaForm } from "./confirmar-firma-form";
import { EnvioPendiente, type RepartidorAsignado } from "./envio-pendiente";
import { ReactivarForm, textoPlazoVencido } from "./reactivar-form";
import { RegistrarEntregaForm } from "./registrar-entrega-form";

export interface EntregaAccionesProps {
  recetaId: string;
  estado: EstadoReceta;
  pagada: boolean;
  itemsExcluidos: number;
  domicilioEnvio: string | null;
  repartidor: RepartidorAsignado | null;
  hayRepartidoresActivos: boolean;
  puedeGestionarRepartidores: boolean;
  puedeRegistrar: boolean;
  puedeConfirmarFirma: boolean;
  retiroVencido: RetiroVencidoEstado | null;
}

export function EntregaAcciones({
  recetaId,
  estado,
  pagada,
  itemsExcluidos,
  domicilioEnvio,
  repartidor,
  hayRepartidoresActivos,
  puedeGestionarRepartidores,
  puedeRegistrar,
  puedeConfirmarFirma,
  retiroVencido,
}: EntregaAccionesProps) {
  const cerrar = useRouteDialogClose();
  // Revalidation flips `estado` while the dialog is still closing, which would flash the next estado's UI; `cerradoCon` holds a stable message.
  const [cerradoCon, setCerradoCon] = useState<string | null>(null);

  function cerrarTrasExito(result: EntregaActionState, mensaje: string): void {
    if (result.status === "success" && cerrar) {
      setCerradoCon(mensaje);
      cerrar();
    }
  }

  async function registrar(prevState: EntregaActionState, formData: FormData): Promise<EntregaActionState> {
    const result = await registrarEntregaAction(prevState, formData);
    cerrarTrasExito(result, formData.get("modalidad") === "ENVIO" ? "Envío registrado: queda pendiente de confirmar su retorno." : "Entrega registrada.");
    return result;
  }

  async function cambiarRepartidor(prevState: EntregaActionState, formData: FormData): Promise<EntregaActionState> {
    const result = await cambiarRepartidorAction(prevState, formData);
    cerrarTrasExito(result, "Repartidor actualizado.");
    return result;
  }

  async function confirmarFirma(prevState: EntregaActionState, formData: FormData): Promise<EntregaActionState> {
    const result = await confirmarFirmaRecibidaAction(prevState, formData);
    cerrarTrasExito(result, "Retorno confirmado: receta entregada.");
    return result;
  }

  const excluidos =
    itemsExcluidos > 0 ? (
      <ToneBadge tone="warn">
        {itemsExcluidos} {itemsExcluidos === 1 ? "ítem excluido, no se entrega" : "ítems excluidos, no se entregan"}
      </ToneBadge>
    ) : null;

  if (cerradoCon) {
    return <p className="text-sm text-zinc-500">{cerradoCon}</p>;
  }

  if (puedeRegistrar && puedeRegistrarEntrega(estado)) {
    return (
      <div className="flex flex-col gap-3">
        {excluidos}
        <RegistrarEntregaForm
          action={registrar}
          recetaId={recetaId}
          pagada={pagada}
          domicilioEnvio={domicilioEnvio}
          hayRepartidoresActivos={hayRepartidoresActivos}
          puedeGestionarRepartidores={puedeGestionarRepartidores}
          onSuccess={cerrar}
        />
      </div>
    );
  }

  if ((puedeRegistrar || puedeConfirmarFirma) && puedeConfirmarFirmaRecibida(estado)) {
    return (
      <div className="flex flex-col gap-4">
        <EnvioPendiente
          recetaId={recetaId}
          domicilioEnvio={domicilioEnvio}
          repartidor={repartidor}
          puedeCambiar={puedeRegistrar && puedeCambiarRepartidor(estado)}
          hayRepartidoresActivos={hayRepartidoresActivos}
          puedeGestionarRepartidores={puedeGestionarRepartidores}
          cambiarAction={cambiarRepartidor}
        />
        {puedeConfirmarFirma ? (
          <div className="border-t border-zinc-200 pt-4">
            <ConfirmarFirmaForm action={confirmarFirma} recetaId={recetaId} pagada={pagada} onSuccess={cerrar} />
          </div>
        ) : null}
      </div>
    );
  }

  if (estado === "RETIRO_VENCIDO") {
    if (!puedeRegistrar || !retiroVencido) {
      return <p className="text-sm text-zinc-600">El plazo de retiro venció.</p>;
    }
    if (retiroVencido.archivada) {
      return (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-zinc-700">{textoPlazoVencido(retiroVencido.vencioEl, retiroVencido.diasRetiroVencido)}</p>
          <p className="flex items-start gap-2 text-sm text-zinc-500">
            <Lock className="mt-0.5 size-4 flex-none" aria-hidden />
            {retiroVencido.loteNumero ? `Archivada en el lote Nro ${retiroVencido.loteNumero}: no se puede reactivar.` : "Archivada: no se puede reactivar."}
          </p>
        </div>
      );
    }
    return (
      <ReactivarForm
        action={reactivarRecetaAction}
        recetaId={recetaId}
        vencioEl={retiroVencido.vencioEl}
        diasRetiroVencido={retiroVencido.diasRetiroVencido}
        preparadosVencidos={retiroVencido.preparadosVencidos}
        dts={retiroVencido.dts}
        operadorEsDt={retiroVencido.operadorEsDt}
      />
    );
  }

  return (
    <p className="flex items-start gap-2 text-sm text-zinc-500">
      <Lock className="mt-0.5 size-4 flex-none" aria-hidden />
      Sin acciones de entrega en estado {ESTADO_RECETA_LABELS[estado]}.
    </p>
  );
}
