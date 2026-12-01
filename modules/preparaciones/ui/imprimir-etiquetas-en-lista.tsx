"use client";

/** "Imprimir" of a Sin imprimir row in Confirmadas: confirms the receta and prints without leaving the list (hoja-etiquetas R17). */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Printer } from "lucide-react";
import { toast } from "@/shared/ui/toast";
import { colorFondoEtiqueta, type FondoEtiquetaConfig } from "@/modules/etiqueta-tamanos/domain/etiqueta-fondo";
import type { HojaEtiqueta } from "@/modules/etiqueta-tamanos/domain/etiqueta-hoja";
import type { EtiquetaTamano } from "@/modules/etiqueta-tamanos/domain/etiqueta-tamano";
import { confirmarReservasRecetaAction, getConfirmacionEtiquetasAction } from "./actions";
import type { ConfirmacionEtiquetasState, PreparacionActionState } from "./action-state";
import { SeleccionarEtiquetasDialog } from "./imprimir-etiqueta-dialog";

type Datos = Extract<ConfirmacionEtiquetasState, { status: "success" }>["datos"];

export interface ImprimirEtiquetasEnListaProps {
  recetaId: string;
  tamanos: readonly EtiquetaTamano[];
  hoja: HojaEtiqueta;
  fondoConfig: FondoEtiquetaConfig | null;
}

export function ImprimirEtiquetasEnLista({ recetaId, tamanos, hoja, fondoConfig }: ImprimirEtiquetasEnListaProps) {
  const router = useRouter();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [cargando, startTransition] = useTransition();

  function abrir() {
    startTransition(async () => {
      const resultado = await getConfirmacionEtiquetasAction(recetaId);
      if (resultado.status === "error") toast(resultado.message);
      else if (resultado.datos.bloqueo) toast(resultado.datos.bloqueo);
      else setDatos(resultado.datos);
    });
  }

  async function confirmar(prevState: PreparacionActionState, formData: FormData): Promise<PreparacionActionState> {
    const state = await confirmarReservasRecetaAction(prevState, formData);
    if (state.status === "success" && state.message) toast(state.message);
    return state;
  }

  if (!datos) {
    return (
      <button type="button" onClick={abrir} disabled={cargando} aria-haspopup="dialog" className="btn btn-primary btn-sm">
        <Printer className="size-3.5" aria-hidden />
        {cargando ? "Abriendo…" : "Imprimir"}
      </button>
    );
  }

  return (
    <SeleccionarEtiquetasDialog
      etiquetas={[]}
      tamanos={tamanos}
      hoja={hoja}
      abrirAlMontar
      small
      confirmacion={{
        recetaId: datos.recetaId,
        items: datos.items.map((item) => ({ ...item, colorFondo: colorFondoEtiqueta(item.formaFarmaceutica, fondoConfig) })),
        mesesVencimiento: datos.mesesVencimiento,
        confirmar,
        deshabilitado: false,
        incluirExcipientes: datos.incluirExcipientes,
      }}
      // The confirmation already refreshed the list; the PDF marks the etiquetas impresa, so refresh again on return.
      onConfirmadasEImpresas={() => window.addEventListener("focus", () => router.refresh(), { once: true })}
    />
  );
}
