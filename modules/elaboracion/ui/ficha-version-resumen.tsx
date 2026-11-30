import type { ReactNode } from "react";
import { ImprimirFichaLink } from "./imprimir-ficha-link";

export interface FichaVersionResumenProps {
  fichaTecnicaId: string;
  version: number;
  cantidadLineas: number;
  generadaEnTexto: string;
  generadaPorNombre: string;
  puedeImprimir: boolean;
  detalle?: ReactNode;
  acciones?: ReactNode;
}

export function FichaVersionResumen({
  fichaTecnicaId,
  version,
  cantidadLineas,
  generadaEnTexto,
  generadaPorNombre,
  puedeImprimir,
  detalle,
  acciones,
}: FichaVersionResumenProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <span className="index-badge w-auto min-w-[1.5rem] px-1.5" aria-hidden>
          v{version}
        </span>
        <div className="min-w-0">
          <p className="text-sm font-medium text-zinc-900">
            Versión {version}
            <span className="ml-2 font-normal text-zinc-500 tabular-nums">
              {cantidadLineas} {cantidadLineas === 1 ? "línea" : "líneas"} de pesaje
            </span>
          </p>
          <p className="text-xs text-zinc-500">
            Generada el <span className="tabular-nums">{generadaEnTexto}</span> por {generadaPorNombre}
          </p>
          {detalle}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {puedeImprimir ? <ImprimirFichaLink fichaTecnicaId={fichaTecnicaId} className="btn btn-secondary btn-sm" /> : null}
        {acciones}
      </div>
    </div>
  );
}
