"use client";

import { useState } from "react";
import { ImportarFacturaPdf } from "./importar-factura-pdf";
import { ImportarFacturaForm, VISTA_PREVIA_MANUAL, type ImportarFacturaFormProps } from "./importar-factura-form/importar-factura-form";
import type { VistaPreviaFactura } from "../domain/importacion-factura-compra";

export function IngresarPartida(props: Pick<ImportarFacturaFormProps, "drogas" | "proveedores" | "unidades" | "puedeCrearProducto" | "unidadesAltaDroga" | "contralorActivo">) {
  const [vistaPrevia, setVistaPrevia] = useState<VistaPreviaFactura | null>(null);
  const [lecturas, setLecturas] = useState(0);

  return (
    <div className="flex flex-col gap-6">
      <ImportarFacturaPdf
        importando={vistaPrevia !== null}
        onLeida={(vista) => {
          setVistaPrevia(vista);
          setLecturas((n) => n + 1);
        }}
        onDescartar={() => setVistaPrevia(null)}
      />
      <div className="panel">
        <div className="panel-body">
          {vistaPrevia ? (
            <ImportarFacturaForm key={lecturas} vistaPrevia={vistaPrevia} {...props} onImportada={() => setVistaPrevia(null)} />
          ) : (
            <ImportarFacturaForm key="manual" vistaPrevia={VISTA_PREVIA_MANUAL} manual {...props} onImportada={() => {}} />
          )}
        </div>
      </div>
    </div>
  );
}
