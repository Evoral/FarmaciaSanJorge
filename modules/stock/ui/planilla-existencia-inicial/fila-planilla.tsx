"use client";

import { useState, useRef, useMemo } from "react";
import {
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Info,
} from "lucide-react";
import { Combobox, filtrarOpciones, type ComboboxOption } from "@/shared/ui/combobox";
import { NumeroInput } from "@/shared/ui/numero-input";
import { relacionConcentracionIngresada } from "@/shared/format/potencia";
import { DateInput } from "@/shared/ui/date-input";
import { numeroParaInput } from "@/shared/decimal/numero-ingresado";
import { parsearActividadOValor } from "../../domain/partida";
import { formatNumero } from "@/shared/format/cantidad";
import type { FilaPlanillaConEstado } from "../../application/get-planilla-relevamiento";
import { GRID_COLS_CLASS, type OpcionConMagnitud } from "./planilla.utils";

export interface FilaPlanillaItemProps {
  fila: FilaPlanillaConEstado;
  saveError?: string;
  drogas: OpcionConMagnitud[];
  unidades: OpcionConMagnitud[];
  buscarDrogas: (q: string) => Promise<readonly ComboboxOption[]>;
  buscarProveedores: (q: string) => Promise<readonly ComboboxOption[]>;
  puedeEditar: boolean;
  onUpdateFila: (patch: Partial<FilaPlanillaConEstado>) => void;
  onGuardarFila: (id: string, formEl: HTMLFormElement | null) => void;
  onQuitarFila: () => void;
  onAgregarFilaEnter: () => void;
}

export function FilaPlanillaItem({
  fila,
  saveError,
  drogas,
  unidades,
  buscarDrogas,
  buscarProveedores,
  puedeEditar,
  onUpdateFila,
  onGuardarFila,
  onQuitarFila,
  onAgregarFilaEnter,
}: FilaPlanillaItemProps) {
  const formRef = useRef<HTMLFormElement>(null);

  const drogaActual = useMemo(() => {
    if (!fila.drogaId) return null;
    return {
      value: fila.drogaId,
      label: fila.drogaNombre ?? "",
    };
  }, [fila.drogaId, fila.drogaNombre]);

  const proveedorActual = useMemo(() => {
    if (!fila.proveedorId) return null;
    return {
      value: fila.proveedorId,
      label: fila.proveedorRazonSocial ?? "",
    };
  }, [fila.proveedorId, fila.proveedorRazonSocial]);

  const drogaElegida = useMemo(
    () => (fila.drogaId ? drogas.find((d) => d.id === fila.drogaId) : undefined),
    [fila.drogaId, drogas],
  );
  const esDrogaUi = fila.drogaSeDosificaEnUi || drogaElegida?.seDosificaEnUi === true;
  const [tipoIngreso, setTipoIngreso] = useState<"" | "GRAMOS" | "UI">(() =>
    fila.actividadDeclarada ? "UI" : fila.potenciaDeclarada ? "GRAMOS" : "",
  );
  const [actividadTexto, setActividadTexto] = useState<string>(() =>
    fila.actividadDeclarada ? numeroParaInput(fila.actividadDeclarada) : "",
  );

  const unidadesFiltradas = useMemo(() => {
    if (!drogaElegida) return unidades;
    return unidades.filter((u) => u.tipoMagnitud === drogaElegida.tipoMagnitud);
  }, [drogaElegida, unidades]);

  const buscarUnidades = useMemo(
    () =>
      filtrarOpciones(
        unidadesFiltradas.map((u) => ({
          value: u.id,
          label: u.label,
        })),
      ),
    [unidadesFiltradas],
  );

  const unidadActual = useMemo(() => {
    if (!fila.unidadMedidaId) return null;
    const u = unidades.find((opt) => opt.id === fila.unidadMedidaId);
    return {
      value: fila.unidadMedidaId,
      label: u ? u.label : (fila.unidadSimbolo ?? ""),
    };
  }, [fila.unidadMedidaId, fila.unidadSimbolo, unidades]);

  function triggerBlurSave() {
    onGuardarFila(fila.id, formRef.current);
  }

  function handleKeyDown(e: React.KeyboardEvent, isLastField = false) {
    if (e.key === "Enter") {
      e.preventDefault();
      if (isLastField) {
        onAgregarFilaEnter();
      }
    }
  }

  return (
    <form
      ref={formRef}
      data-fila="relevamiento-fila"
      onSubmit={(e) => e.preventDefault()}
      className={`rounded-lg border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 flex flex-col gap-3 @3xl:rounded-none @3xl:border-0 @3xl:border-b @3xl:bg-transparent @3xl:p-0 @3xl:py-2.5 @3xl:shadow-none @3xl:grid ${GRID_COLS_CLASS} @3xl:items-center @3xl:gap-2`}
    >
      <div className="flex flex-col gap-1 @3xl:contents">
        <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400 @3xl:hidden">
          Droga o insumo
        </label>
        <div className="min-w-0" onKeyDown={(e) => handleKeyDown(e, false)}>
          <Combobox
            id={`droga-${fila.id}`}
            label="Droga o insumo"
            hideLabel
            placeholder="Elegir droga"
            name="drogaId"
            size="sm"
            disabled={!puedeEditar}
            search={buscarDrogas}
            value={drogaActual}
            onChange={(opcion) => {
              const d = opcion ? drogas.find((item) => item.id === opcion.value) : undefined;
              let nuevaUnidadId = fila.unidadMedidaId;
              let nuevaUnidadSimbolo = fila.unidadSimbolo;
              if (d && !nuevaUnidadId) {
                const primera = unidades.find((u) => u.tipoMagnitud === d.tipoMagnitud);
                if (primera) {
                  nuevaUnidadId = primera.id;
                  nuevaUnidadSimbolo = primera.simbolo ?? null;
                }
              }
              const cambioDroga = (opcion?.value ?? null) !== fila.drogaId;
              if (cambioDroga) {
                setTipoIngreso("");
                setActividadTexto("");
              }
              onUpdateFila({
                drogaId: opcion?.value ?? null,
                drogaNombre: opcion?.label ?? null,
                drogaClase: d?.clase ?? null,
                drogaSeDosificaEnUi: d?.seDosificaEnUi ?? false,
                unidadMedidaId: nuevaUnidadId,
                unidadSimbolo: nuevaUnidadSimbolo,
                ...(cambioDroga ? { potenciaDeclarada: null, actividadDeclarada: null } : {}),
              });
              onGuardarFila(fila.id, formRef.current);
            }}
          />
        </div>
      </div>

      <div className="flex flex-col gap-1 @3xl:contents">
        <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400 @3xl:hidden">
          Lote
        </label>
        <input
          name="lote"
          value={fila.lote ?? ""}
          placeholder="Lote"
          disabled={!puedeEditar}
          onChange={(e) => onUpdateFila({ lote: e.target.value })}
          onBlur={triggerBlurSave}
          onKeyDown={(e) => handleKeyDown(e, false)}
          className="input input-sm font-mono min-w-0 truncate"
        />
      </div>

      <div className="flex flex-col gap-1 @3xl:contents">
        <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400 @3xl:hidden">
          Vencimiento
        </label>
        <div className="min-w-0" onBlur={triggerBlurSave} onKeyDown={(e) => handleKeyDown(e, false)}>
          <DateInput
            name="fechaVencimiento"
            precision="month"
            size="sm"
            value={fila.fechaVencimiento ?? ""}
            disabled={!puedeEditar}
            onValueChange={(val) => {
              onUpdateFila({ fechaVencimiento: val || null });
              onGuardarFila(fila.id, formRef.current);
            }}
          />
        </div>
      </div>

      <div className="flex flex-col gap-1 @3xl:contents">
        <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400 @3xl:hidden">
          Cantidad contada
        </label>
        <NumeroInput
          name="cantidad"
          value={fila.cantidad ?? ""}
          placeholder="Cant."
          disabled={!puedeEditar}
          onValueChange={(val) => onUpdateFila({ cantidad: val || null })}
          onBlur={triggerBlurSave}
          onKeyDown={(e) => handleKeyDown(e, false)}
          className="input input-sm font-mono text-right min-w-0 truncate"
        />
      </div>

      <div className="flex flex-col gap-1 @3xl:contents">
        <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400 @3xl:hidden">
          Unidad
        </label>
        <div className="min-w-0" onKeyDown={(e) => handleKeyDown(e, false)}>
          <Combobox
            id={`unidad-${fila.id}`}
            label="Unidad"
            hideLabel
            placeholder="Unidad"
            name="unidadMedidaId"
            size="sm"
            disabled={!puedeEditar}
            search={buscarUnidades}
            value={unidadActual}
            onChange={(opcion) => {
              const u = opcion ? unidades.find((item) => item.id === opcion.value) : undefined;
              onUpdateFila({
                unidadMedidaId: opcion?.value ?? null,
                unidadSimbolo: u?.simbolo ?? null,
              });
              onGuardarFila(fila.id, formRef.current);
            }}
          />
        </div>
      </div>

      <div className="flex flex-col gap-1 @3xl:contents">
        <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400 @3xl:hidden">
          {esDrogaUi ? "Pureza (%) o U.I." : "Pureza (%)"}
        </label>
        {!esDrogaUi ? (
          <div className="flex flex-col gap-0.5 min-w-0">
            <NumeroInput
              name="potenciaDeclarada"
              value={fila.potenciaDeclarada ?? ""}
              placeholder="%"
              title="Un extracto 3:1 es 300"
              disabled={!puedeEditar}
              onValueChange={(val) => onUpdateFila({ potenciaDeclarada: val || null, actividadDeclarada: null })}
              onBlur={triggerBlurSave}
              onKeyDown={(e) => handleKeyDown(e, false)}
              className="input input-sm font-mono text-right min-w-0 truncate"
            />
            {relacionConcentracionIngresada(fila.potenciaDeclarada) !== null ? (
              <span className="text-right text-xs text-zinc-500">Concentración {relacionConcentracionIngresada(fila.potenciaDeclarada)}</span>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-1 min-w-0">
            <select
              name="tipoIngreso"
              aria-label="Cómo ingresa"
              disabled={!puedeEditar}
              value={tipoIngreso}
              onChange={(e) => {
                const next = e.target.value as "" | "GRAMOS" | "UI";
                setTipoIngreso(next);
                if (next === "GRAMOS") {
                  setActividadTexto("");
                  onUpdateFila({ actividadDeclarada: null });
                  onGuardarFila(fila.id, formRef.current);
                } else if (next === "UI") {
                  onUpdateFila({ potenciaDeclarada: null });
                  onGuardarFila(fila.id, formRef.current);
                }
              }}
              className="input input-sm min-w-0"
            >
              <option value="">Elegir g / U.I.</option>
              <option value="GRAMOS">En gramos (%)</option>
              <option value="UI">En U.I.</option>
            </select>
            {tipoIngreso === "GRAMOS" ? (
              <NumeroInput
                name="potenciaDeclarada"
                value={fila.potenciaDeclarada ?? ""}
                placeholder="%"
                disabled={!puedeEditar}
                onValueChange={(val) => onUpdateFila({ potenciaDeclarada: val || null, actividadDeclarada: null })}
                onBlur={triggerBlurSave}
                onKeyDown={(e) => handleKeyDown(e, false)}
                className="input input-sm font-mono text-right min-w-0 truncate"
              />
            ) : tipoIngreso === "UI" ? (
              <>
                <input
                  name="actividadDeclarada"
                  value={actividadTexto}
                  placeholder="1000 U.I. cada 10 g"
                  disabled={!puedeEditar}
                  onChange={(e) => {
                    const txt = e.target.value;
                    setActividadTexto(txt);
                    const parsed = txt.trim() ? parsearActividadOValor(txt) : null;
                    onUpdateFila({
                      potenciaDeclarada: null,
                      actividadDeclarada: parsed && parsed.ok ? parsed.uiPorGramo.toString() : null,
                    });
                  }}
                  onBlur={triggerBlurSave}
                  onKeyDown={(e) => handleKeyDown(e, false)}
                  className="input input-sm font-mono min-w-0 truncate"
                />
                {actividadTexto.trim() ? (() => {
                  const parsed = parsearActividadOValor(actividadTexto);
                  return (
                    <span className="text-[11px] font-mono text-zinc-500 truncate">
                      {parsed.ok ? `= ${formatNumero(parsed.uiPorGramo)} U.I./g` : parsed.mensaje}
                    </span>
                  );
                })() : null}
              </>
            ) : null}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-1 @3xl:contents">
        <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400 @3xl:hidden">
          Costo por {fila.unidadSimbolo || "unidad"}
        </label>
        <NumeroInput
          name="costoUnitario"
          value={fila.costoUnitario ? numeroParaInput(fila.costoUnitario) : ""}
          placeholder={fila.unidadSimbolo ? `$ / ${fila.unidadSimbolo}` : "$"}
          aria-label={`Costo por ${fila.unidadSimbolo || "unidad"}`}
          disabled={!puedeEditar}
          onValueChange={(val) => onUpdateFila({ costoUnitario: val || null })}
          onBlur={triggerBlurSave}
          onKeyDown={(e) => handleKeyDown(e, false)}
          className="input input-sm font-mono text-right min-w-0 truncate"
        />
      </div>

      {/* Last input: Enter adds a row. */}
      <div className="flex flex-col gap-1 @3xl:contents">
        <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400 @3xl:hidden">
          Proveedor (opcional)
        </label>
        <div className="min-w-0" onKeyDown={(e) => handleKeyDown(e, true)}>
          <Combobox
            id={`proveedor-${fila.id}`}
            label="Proveedor"
            hideLabel
            placeholder="Sin proveedor"
            name="proveedorId"
            size="sm"
            disabled={!puedeEditar}
            search={buscarProveedores}
            value={proveedorActual}
            onChange={(opcion) => {
              onUpdateFila({
                proveedorId: opcion?.value ?? null,
                proveedorRazonSocial: opcion?.label ?? null,
              });
              onGuardarFila(fila.id, formRef.current);
            }}
          />
        </div>
      </div>

      <div className="flex items-center gap-1.5 min-w-0 pt-2 @3xl:pt-0 overflow-hidden">
        <EstadoFilaBadge estado={fila.estado} />
      </div>

      <div className="flex items-center justify-end @3xl:justify-center w-10">
        {puedeEditar ? (
          <button
            type="button"
            onClick={onQuitarFila}
            aria-label="Quitar fila"
            title="Quitar fila"
            className="btn btn-ghost btn-sm text-zinc-400 hover:text-red-600 p-1"
          >
            <Trash2 className="size-4" aria-hidden />
          </button>
        ) : null}
      </div>

      {saveError ? (
        <div className="col-span-full pt-1 text-xs font-medium text-red-600 dark:text-red-400">
          {saveError}
        </div>
      ) : null}
    </form>
  );
}

export function EstadoFilaBadge({ estado }: { estado: FilaPlanillaConEstado["estado"] }) {
  if (estado.tipo === "lista") {
    return (
      <span
        className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
        title="Lista para pasar a stock"
      >
        <CheckCircle2 className="size-3" aria-hidden />
        <span>Lista</span>
      </span>
    );
  }

  if (estado.tipo === "incompleta") {
    return (
      <span
        className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-700 bg-zinc-100 border border-zinc-200 rounded px-1.5 py-0.5 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700 truncate"
        title={estado.motivo}
      >
        <Info className="size-3 shrink-0" aria-hidden />
        <span className="truncate">
          {estado.campoFaltante ? `Falta ${estado.campoFaltante}` : "Incompleta"}
        </span>
      </span>
    );
  }

  if (estado.tipo === "se_suma") {
    return (
      <span
        className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded px-1.5 py-0.5 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800"
        title={estado.motivo ?? "Se suma"}
      >
        <Plus className="size-3" aria-hidden />
        <span>Se suma</span>
      </span>
    );
  }

  if (estado.tipo === "en_conflicto") {
    return (
      <span
        className="inline-flex items-center gap-1 text-[11px] font-medium text-red-700 bg-red-50 border border-red-200 rounded px-1.5 py-0.5 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800 truncate"
        title={estado.motivo ?? estado.diferencia}
      >
        <AlertTriangle className="size-3 shrink-0" aria-hidden />
        <span className="truncate">{estado.diferencia ?? "Conflicto"}</span>
      </span>
    );
  }

  return null;
}
