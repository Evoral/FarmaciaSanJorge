"use client";

/**
 * `key={totalLecturas}` remounts `RecetaForm` on each reading so stale state never leaks;
 * cross-keyed import panels clear the other panel's stale error without remounting the active one.
 */
import { useState } from "react";
import { ImportarRecetaPdf } from "./importar-receta-pdf";
import { ImportarRecetaQr } from "./importar-receta-qr";
import { RecetaForm } from "./receta-form/receta-form";
import type { FuenteImportacion, VistaPreviaImportacion } from "../domain/importacion-receta";
import type { ModoLectorQr } from "../domain/modo-lector-qr";
import type { UnidadOpcion } from "../infrastructure/formulario-queries";

export interface NuevaRecetaProps {
  unidades: UnidadOpcion[];
  puedePresupuestar: boolean;
  puedeVerCosto?: boolean;
  modoLectorFarmacia: ModoLectorQr;
  tenantId: string;
}

export function NuevaReceta({ unidades, puedePresupuestar, puedeVerCosto = false, modoLectorFarmacia, tenantId }: NuevaRecetaProps) {
  const [vistaPrevia, setVistaPrevia] = useState<VistaPreviaImportacion | null>(null);
  const [lecturas, setLecturas] = useState<Record<FuenteImportacion, number>>({ PDF: 0, QR: 0 });

  const onLeida = (vista: VistaPreviaImportacion) => {
    setVistaPrevia(vista);
    setLecturas((n) => ({ ...n, [vista.fuente]: n[vista.fuente] + 1 }));
  };
  const onDescartar = () => setVistaPrevia(null);
  const totalLecturas = lecturas.PDF + lecturas.QR;

  return (
    <div className="flex flex-col gap-6">
      <div className="panel">
        <div className="panel-header">
          <h2>Importar una receta digital</h2>
          <p>Precarga el formulario. No se guarda nada hasta que confirmes.</p>
        </div>
        <div className="@container divide-y divide-zinc-100">
          <ImportarRecetaPdf key={`pdf-${lecturas.QR}`} importando={vistaPrevia?.fuente === "PDF"} onLeida={onLeida} onDescartar={onDescartar} />
          <ImportarRecetaQr key={`qr-${lecturas.PDF}`} importando={vistaPrevia?.fuente === "QR"} onLeida={onLeida} onDescartar={onDescartar} autoEnfocar={totalLecturas === 0}
            modoLectorFarmacia={modoLectorFarmacia}
            tenantId={tenantId}
          />
        </div>
      </div>
      {vistaPrevia ? (
        <RecetaForm key={totalLecturas} mode="importar" vistaPrevia={vistaPrevia} unidades={unidades} disabled={false} puedePresupuestar={puedePresupuestar} puedeVerCosto={puedeVerCosto} />
      ) : (
        <RecetaForm mode="crear" unidades={unidades} disabled={false} puedePresupuestar={puedePresupuestar} puedeVerCosto={puedeVerCosto} />
      )}
    </div>
  );
}
