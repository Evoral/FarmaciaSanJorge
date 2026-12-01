"use client";

/** Rendered at the same tree position for both states so `recienGenerada` survives the refresh and opens the print dialog automatically. */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { SimpleForm } from "@/shared/ui/simple-form";
import type { HojaEtiqueta } from "@/modules/etiqueta-tamanos/domain/etiqueta-hoja";
import type { EtiquetaTamano } from "@/modules/etiqueta-tamanos/domain/etiqueta-tamano";
import { generarEtiquetaAction } from "./actions";
import { EtiquetaImpresaDialog } from "./etiqueta-impresa-dialog";
import { ImprimirEtiquetaDialog } from "./imprimir-etiqueta-dialog";

export interface EtiquetaParaImprimirProps {
  preparacionId: string;
  generada: boolean;
  impresa?: boolean;
  puedeGenerar: boolean;
  puedeImprimir: boolean;
  tamanos: readonly EtiquetaTamano[];
  hoja: HojaEtiqueta;
  variant?: "primary" | "secondary";
  small?: boolean;
  colorFondo?: string | null;
  siguientePaso?: boolean;
}

export function EtiquetaParaImprimir({
  preparacionId,
  generada,
  impresa = false,
  puedeGenerar,
  puedeImprimir,
  tamanos,
  hoja,
  variant = "secondary",
  small = true,
  colorFondo,
  siguientePaso = false,
}: EtiquetaParaImprimirProps) {
  const router = useRouter();
  const [recienGenerada, setRecienGenerada] = useState(false);
  const [impresaEnSesion, setImpresaEnSesion] = useState(false);
  const [aperturaSiguiente, setAperturaSiguiente] = useState(0);

  function alImprimir() {
    setImpresaEnSesion(true);
    setAperturaSiguiente((n) => n + 1);
    // The PDF request marks the etiqueta impresa; refresh once the user is back from the PDF window.
    window.addEventListener("focus", () => router.refresh(), { once: true });
  }

  if (generada) {
    return puedeImprimir ? (
      <>
        <ImprimirEtiquetaDialog
          preparacionId={preparacionId}
          tamanos={tamanos}
          hoja={hoja}
          variant={variant}
          small={small}
          abrirAlMontar={recienGenerada}
          reimprimir={impresa || impresaEnSesion}
          colorFondo={colorFondo}
          onImpreso={siguientePaso ? alImprimir : undefined}
        />
        {siguientePaso ? <EtiquetaImpresaDialog apertura={aperturaSiguiente} /> : null}
      </>
    ) : null;
  }
  if (!puedeGenerar) return null;

  return (
    <SimpleForm
      action={generarEtiquetaAction}
      accion="etiquetas.generar"
      submitLabel={puedeImprimir ? "Imprimir etiqueta" : "Generar etiqueta"}
      pendingLabel="Generando…"
      submitVariant={variant}
      submitSize={small ? "sm" : undefined}
      layout="inline"
      // The print dialog that opens next is the feedback: no "Etiqueta generada." toast.
      successMessage={() => undefined}
      onSuccess={() => setRecienGenerada(true)}
    >
      <input type="hidden" name="preparacionId" value={preparacionId} />
    </SimpleForm>
  );
}
