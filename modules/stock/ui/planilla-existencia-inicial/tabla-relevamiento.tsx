"use client";

import type { Dispatch, RefObject, SetStateAction } from "react";
import {
  Plus,
  ArrowRight,
  AlertTriangle,
  X,
  FileSpreadsheet,
  Download,
} from "lucide-react";
import type { ComboboxOption } from "@/shared/ui/combobox";
import { agregarYEnfocar, filaDeLista } from "@/shared/ui/enfocar-al-agregar";
import type { ImportarPlanillaExcelResultado } from "../../application/importar-planilla-excel";
import type { FilaPlanillaConEstado } from "../../application/get-planilla-relevamiento";
import {
  GRID_COLS_CLASS,
  type OpcionConMagnitud,
} from "./planilla.utils";
import { FilaPlanillaItem } from "./fila-planilla";

export interface TablaRelevamientoProps {
  filas: FilaPlanillaConEstado[];
  filasValidas: FilaPlanillaConEstado[];
  puedeEditar: boolean;
  puedePasarAStock: boolean;
  ultimoResultadoImport: ImportarPlanillaExcelResultado | null;
  setUltimoResultadoImport: Dispatch<SetStateAction<ImportarPlanillaExcelResultado | null>>;
  setAperturaImport: Dispatch<SetStateAction<number>>;
  importDialogRef: RefObject<HTMLDialogElement | null>;
  dialogRef: RefObject<HTMLDialogElement | null>;
  handleAgregarFila: () => void;
  rowErrors: Map<string, string>;
  drogas: OpcionConMagnitud[];
  unidades: OpcionConMagnitud[];
  buscarDrogas: (query: string) => Promise<readonly ComboboxOption[]>;
  buscarProveedores: (query: string) => Promise<readonly ComboboxOption[]>;
  updateFila: (id: string, patch: Partial<FilaPlanillaConEstado>) => void;
  guardarFila: (id: string, formEl: HTMLFormElement | null) => void;
  handleQuitarFila: (id: string) => Promise<void>;
}

export function TablaRelevamiento({
  filas,
  filasValidas,
  puedeEditar,
  puedePasarAStock,
  ultimoResultadoImport,
  setUltimoResultadoImport,
  setAperturaImport,
  importDialogRef,
  dialogRef,
  handleAgregarFila,
  rowErrors,
  drogas,
  unidades,
  buscarDrogas,
  buscarProveedores,
  updateFila,
  guardarFila,
  handleQuitarFila,
}: TablaRelevamientoProps) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
            Planilla de relevamiento ({filas.length})
          </h2>
          <p className="text-xs text-zinc-500">
            Borrador compartido: los cambios se guardan automáticamente al salir de cada campo.
          </p>
        </div>
        {puedeEditar ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                agregarYEnfocar(handleAgregarFila, () =>
                  filaDeLista("relevamiento-fila"),
                )
              }
              className="btn btn-secondary btn-sm"
            >
              <Plus className="size-4" aria-hidden />
              <span>Agregar fila</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAperturaImport((n) => n + 1);
                importDialogRef.current?.showModal();
              }}
              className="btn btn-secondary btn-sm"
            >
              <FileSpreadsheet className="size-4" aria-hidden />
              <span>Importar desde Excel</span>
            </button>
            <a
              href="/api/stock/existencia-inicial/plantilla/xlsx"
              download="plantilla-existencia-inicial.xlsx"
              className="btn btn-ghost btn-sm"
            >
              <Download className="size-4" aria-hidden />
              <span>Descargar plantilla</span>
            </a>
            <button
              type="button"
              onClick={() => dialogRef.current?.showModal()}
              disabled={filasValidas.length === 0 || !puedePasarAStock}
              className="btn btn-primary btn-sm"
            >
              <ArrowRight className="size-4" aria-hidden />
              <span>Pasar a stock ({filasValidas.length})</span>
            </button>
          </div>
        ) : null}
      </div>

      {ultimoResultadoImport && ultimoResultadoImport.noReconocidos.length > 0 ? (
        <div className="flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50/80 p-4 text-xs dark:border-amber-900/60 dark:bg-amber-950/30">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span className="font-semibold text-amber-900 dark:text-amber-200">
                Última importación: {ultimoResultadoImport.filasImportadas} fila{ultimoResultadoImport.filasImportadas === 1 ? "" : "s"} importada{ultimoResultadoImport.filasImportadas === 1 ? "" : "s"}, {ultimoResultadoImport.noReconocidos.length} celda{ultimoResultadoImport.noReconocidos.length === 1 ? "" : "s"} no reconocida{ultimoResultadoImport.noReconocidos.length === 1 ? "" : "s"}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setUltimoResultadoImport(null)}
              aria-label="Descartar aviso"
              className="btn btn-ghost btn-xs text-amber-800 dark:text-amber-300"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </div>
          <p className="text-zinc-600 dark:text-zinc-400">
            Las siguientes celdas no se reconocieron y quedaron en blanco o con el texto leído para completar en la planilla:
          </p>
          <div className="max-h-48 overflow-y-auto divide-y divide-amber-200/60 dark:divide-amber-900/40">
            {ultimoResultadoImport.noReconocidos.map((item, idx) => (
              <div key={idx} className="flex flex-wrap items-center justify-between gap-2 py-1">
                <span className="font-medium text-zinc-800 dark:text-zinc-200">
                  Fila {item.fila} · {item.columna}:
                </span>
                <span className="text-zinc-600 dark:text-zinc-400 truncate max-w-xs" title={item.valor}>
                  «{item.valor || "(vacío)"}»
                </span>
                <span className="text-amber-700 dark:text-amber-400">
                  {item.motivo}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="@container w-full">
        <div
          className={`hidden @3xl:grid ${GRID_COLS_CLASS} items-center gap-2 pb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500 border-b border-zinc-200 dark:border-zinc-800`}
        >
          <div className="min-w-0 truncate">Droga / Insumo</div>
          <div className="min-w-0 truncate">Lote</div>
          <div className="min-w-0 truncate">Vencimiento</div>
          <div className="min-w-0 truncate">Cantidad</div>
          <div className="min-w-0 truncate">Unidad</div>
          <div className="min-w-0 truncate">Pureza (%)</div>
          <div className="min-w-0 truncate" title="Precio de una unidad de la fila (ej. $ por kg)">Costo por unidad</div>
          <div className="min-w-0 truncate">Proveedor</div>
          <div className="min-w-0 truncate">Estado</div>
          <div></div>
        </div>

        {filas.length === 0 ? (
          <div className="rounded-lg border border-dashed border-zinc-300 p-8 text-center dark:border-zinc-700">
            <p className="text-sm text-zinc-500">
              La planilla está vacía. Agregá filas con el botón &ldquo;Agregar fila&rdquo;.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3 @3xl:gap-0 divide-y divide-zinc-200 dark:divide-zinc-800">
            {filas.map((fila) => (
              <FilaPlanillaItem
                key={fila.id}
                fila={fila}
                saveError={rowErrors.get(fila.id)}
                drogas={drogas}
                unidades={unidades}
                buscarDrogas={buscarDrogas}
                buscarProveedores={buscarProveedores}
                puedeEditar={puedeEditar}
                onUpdateFila={(patch) => updateFila(fila.id, patch)}
                onGuardarFila={(id, formEl) => guardarFila(id, formEl)}
                onQuitarFila={() => handleQuitarFila(fila.id)}
                onAgregarFilaEnter={() =>
                  agregarYEnfocar(handleAgregarFila, () =>
                    filaDeLista("relevamiento-fila"),
                  )
                }
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
