"use client";

import { Plus, Trash2 } from "lucide-react";
import { ToneBadge } from "@/shared/ui/status-badge";
import { NumeroInput } from "@/shared/ui/numero-input";
import { agregarYEnfocar, filaDeLista } from "@/shared/ui/enfocar-al-agregar";
import { RecordarSinonimoSwitch } from "@/shared/ui/recordar-sinonimo-switch";
import { DrogaPicker } from "../droga-picker";
import { FORMAS_FARMACEUTICAS, MODOS_EXPRESION, esFormaCapsular } from "../../domain/receta";
import { FORMA_FARMACEUTICA_LABELS, MODO_EXPRESION_LABELS } from "@/shared/labels/enum-labels";
import type { FormaFarmaceutica, ModoExpresion } from "../../domain/receta";
import type { UnidadOpcion } from "../../infrastructure/formulario-queries";
import { OpcionesUnidad } from "./campos";
import {
  cambioDeForma,
  esPorcentaje,
  FRACCIONES_DOSIS,
  magnitudDe,
  opcionFraccion,
  PORCENTAJE,
  referenciaPorDefecto,
  referenciasSegunTotal,
  UNIDAD_POR_FORMA,
  unidadDePorcentaje,
} from "./receta-form-estado";
import type { ComponenteState, ItemState, UnidadesTotalPorDefecto } from "./receta-form-estado";

export interface ItemRecetaProps {
  item: ItemState;
  itemIdx: number;
  totalItems: number;
  mode: "crear" | "editar" | "importar";
  importacion: boolean;
  disabled: boolean;
  unidades: UnidadOpcion[];
  unidadMgId: string;
  unidadesTotal: UnidadesTotalPorDefecto;
  onActualizarItem: (idx: number, patch: Partial<ItemState>) => void;
  onQuitarItem: (idx: number) => void;
  onActualizarComponente: (itemIdx: number, compIdx: number, patch: Partial<ComponenteState>) => void;
  onAgregarComponente: (itemIdx: number) => void;
  onQuitarComponente: (itemIdx: number, compIdx: number) => void;
}

export function ItemReceta({
  item,
  itemIdx,
  totalItems,
  mode,
  importacion,
  disabled,
  unidades,
  unidadMgId,
  unidadesTotal,
  onActualizarItem,
  onQuitarItem,
  onActualizarComponente,
  onAgregarComponente,
  onQuitarComponente,
}: ItemRecetaProps) {
  return (
    <fieldset data-fila="receta-item" className="group-card" disabled={disabled}>
      <legend className="sr-only">Ítem {itemIdx + 1}</legend>
      <div className="group-card-header">
        <span className="index-badge" aria-hidden>
          {itemIdx + 1}
        </span>
        <p className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-900">
          {item.descripcion.trim() || FORMA_FARMACEUTICA_LABELS[item.formaFarmaceutica]}
          <span className="ml-2 font-normal text-zinc-500">
            {item.componentes.length} {item.componentes.length === 1 ? "componente" : "componentes"}
          </span>
        </p>
        {totalItems > 1 ? (
          <button type="button" onClick={() => onQuitarItem(itemIdx)} className="btn btn-danger-ghost btn-sm" aria-label={`Quitar ítem ${itemIdx + 1}`}>
            <Trash2 className="size-3.5" aria-hidden />
            <span className="hidden sm:inline">Quitar ítem</span>
          </button>
        ) : null}
      </div>

      <div className="@container flex flex-col gap-6 p-4 sm:p-5">
        <div className="grid gap-4 @lg:grid-cols-2 @4xl:grid-cols-4">
          <div className="field @lg:col-span-2">
            <label htmlFor={`item-${itemIdx}-desc`} className="field-label">
              Nombre del preparado
            </label>
            <input id={`item-${itemIdx}-desc`} value={item.descripcion} onChange={(e) => onActualizarItem(itemIdx, { descripcion: e.target.value })} placeholder="Opcional · Ej.: Crema hidratante" className="input" />
          </div>

          <div className="field">
            <label htmlFor={`item-${itemIdx}-forma`} className="field-label">
              Tipo de preparado
            </label>
            <select id={`item-${itemIdx}-forma`} value={item.formaFarmaceutica} onChange={(e) => {
                const cambio = cambioDeForma(item, e.target.value as FormaFarmaceutica, unidadesTotal);
                onActualizarItem(itemIdx, cambio.unidadTotalId ? { ...cambio, componentes: referenciasSegunTotal(item.componentes, cambio.unidadTotalId, unidades) } : cambio);
              }} className="input">
              {FORMAS_FARMACEUTICAS.map((f) => (
                <option key={f} value={f}>
                  {FORMA_FARMACEUTICA_LABELS[f]}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor={`item-${itemIdx}-duracion`} className="field-label">
              Duración del tratamiento (días)
            </label>
            <NumeroInput
              id={`item-${itemIdx}-duracion`}
              inputMode="numeric"
              value={item.duracionTratamientoDias}
              onValueChange={(valor) => {
                const duracionTratamientoDias = valor;
                // Manual alta: assume 1/day for capsular formas until user edits cantidadUnidades.
                const autocompletar = mode === "crear" && esFormaCapsular(item.formaFarmaceutica) && !item.cantidadUnidadesEditada && duracionTratamientoDias.trim().length > 0;
                onActualizarItem(itemIdx, autocompletar ? { duracionTratamientoDias, cantidadUnidades: duracionTratamientoDias } : { duracionTratamientoDias });
              }}
              placeholder="Opcional"
              aria-label="Duración del tratamiento (días)"
              className="input"
            />
          </div>

          <div className="field">
            <label htmlFor={`item-${itemIdx}-cu`} className="field-label">
              Cantidad de {UNIDAD_POR_FORMA[item.formaFarmaceutica] ?? "unidades"}
            </label>
            <NumeroInput id={`item-${itemIdx}-cu`} inputMode="numeric" value={item.cantidadUnidades} onValueChange={(valor) => onActualizarItem(itemIdx, { cantidadUnidades: valor, cantidadUnidadesEditada: true })} className="input" />
          </div>

          {esFormaCapsular(item.formaFarmaceutica) ? (
            <div className="field">
              <label htmlFor={`item-${itemIdx}-frac`} className="field-label">
                Dosis por unidad
              </label>
              <select id={`item-${itemIdx}-frac`} value={opcionFraccion(item.fraccionDosisPorUnidad)} onChange={(e) => onActualizarItem(itemIdx, { fraccionDosisPorUnidad: e.target.value })} className="input">
                {FRACCIONES_DOSIS.map((f) => (
                  <option key={f.valor} value={f.valor}>
                    {f.etiqueta}
                  </option>
                ))}
                {FRACCIONES_DOSIS.some((f) => f.valor === opcionFraccion(item.fraccionDosisPorUnidad)) ? null : (
                  <option value={item.fraccionDosisPorUnidad}>{item.fraccionDosisPorUnidad}</option>
                )}
              </select>
            </div>
          ) : null}

          {esFormaCapsular(item.formaFarmaceutica) ? null : (
            <div className="field @lg:col-span-2">
              <span id={`item-${itemIdx}-total-label`} className="field-label">
                Cantidad de {FORMA_FARMACEUTICA_LABELS[item.formaFarmaceutica].toLowerCase()} a preparar
              </span>
              <div className="flex gap-2" role="group" aria-labelledby={`item-${itemIdx}-total-label`}>
                <label htmlFor={`item-${itemIdx}-total`} className="sr-only">
                  Cantidad de {FORMA_FARMACEUTICA_LABELS[item.formaFarmaceutica].toLowerCase()} a preparar
                </label>
                <NumeroInput id={`item-${itemIdx}-total`} value={item.cantidadTotal} onValueChange={(valor) => onActualizarItem(itemIdx, { cantidadTotal: valor })} className="input w-28 flex-none" />
                <label htmlFor={`item-${itemIdx}-unidad-total`} className="sr-only">
                  Unidad del total
                </label>
                <select id={`item-${itemIdx}-unidad-total`} value={item.unidadTotalId} onChange={(e) => onActualizarItem(itemIdx, { unidadTotalId: e.target.value, componentes: referenciasSegunTotal(item.componentes, e.target.value, unidades) })} className="input min-w-0 flex-1">
                  <option value="">Sin unidad</option>
                  <OpcionesUnidad unidades={unidades.filter((u) => u.tipoMagnitud !== "ACTIVIDAD")} />
                </select>
              </div>
            </div>
          )}

          <div className="field @lg:col-span-2">
            <label htmlFor={`item-${itemIdx}-posologia`} className="field-label">
              Posología
            </label>
            <input id={`item-${itemIdx}-posologia`} value={item.posologia} onChange={(e) => onActualizarItem(itemIdx, { posologia: e.target.value })} placeholder="Opcional · Ej.: 1 cada 12 horas" className="input" />
          </div>

          <div className="field @lg:col-span-2">
            <label htmlFor={`item-${itemIdx}-obs`} className="field-label">
              Observaciones
            </label>
            <input id={`item-${itemIdx}-obs`} value={item.observaciones} onChange={(e) => onActualizarItem(itemIdx, { observaciones: e.target.value })} placeholder="Opcional" className="input" />
          </div>
        </div>

        <div>
          <div className="mb-1 border-b border-zinc-200 pb-2">
            <h3 className="text-sm font-semibold text-zinc-900">Componentes</h3>
          </div>

          <ol>
            {item.componentes.map((c, compIdx) => (
              // pb-20 reserves space for the "Por" selector positioned below Unidad.
              <li key={compIdx} data-fila={`receta-componente-${itemIdx}`} className={c.modoExpresion === "CONCENTRACION" && !esPorcentaje(c) ? "repeat-row pb-20" : "repeat-row"}>
                {importacion && c.drogaTexto ? (
                  <p className="flex w-full flex-wrap items-center gap-2 text-xs text-zinc-600">
                    En la receta: «{c.drogaTexto}»
                    {c.sinMatch ? <ToneBadge tone="warn">Sin coincidencia en el catálogo: elegí la droga</ToneBadge> : null}
                  </p>
                ) : null}

                <span className="index-badge mb-2" data-size="sm" aria-hidden>
                  {compIdx + 1}
                </span>

                <div className="min-w-[14rem] flex-[2_1_14rem]">
                  <DrogaPicker
                    label={`Componente ${compIdx + 1}: droga`}
                    selectedId={c.drogaId}
                    selectedLabel={c.drogaNombre}
                    selectedSinonimo={c.sinonimo}
                    selectedSinonimoId={c.drogaAliasId}
                    onSelect={(droga) => {
                      // A new pick (or clear) replaces the synonym because it belongs to the previous droga.
                      const esUiActual = magnitudDe(c.unidadMedidaId, unidades) === "ACTIVIDAD";
                      const unidadMedidaId = droga
                        ? esPorcentaje(c) || (esUiActual && !droga.seDosificaEnUi)
                          ? droga.unidadBaseId
                          : c.unidadMedidaId || droga.unidadBaseId
                        : "";
                      onActualizarComponente(itemIdx, compIdx, {
                        drogaId: droga?.drogaId ?? "",
                        drogaNombre: droga?.nombre ?? "",
                        drogaAliasId: droga?.drogaAliasId ?? null,
                        sinonimo: droga?.sinonimo ?? null,
                        unidadBaseId: droga?.unidadBaseId,
                        seDosificaEnUi: droga?.seDosificaEnUi ?? false,
                        unidadMedidaId,
                      });
                    }}
                  />
                </div>

                <div className="field w-36">
                  <label htmlFor={`item-${itemIdx}-comp-${compIdx}-modo`} className="field-label">
                    Modo
                  </label>
                  <select
                    id={`item-${itemIdx}-comp-${compIdx}-modo`}
                    value={c.modoExpresion}
                    onChange={(e) => {
                      const modoExpresion = e.target.value as ModoExpresion;
                      const cantidad = modoExpresion === "CS" || modoExpresion === "CSP" ? "" : c.cantidad;
                      // Concentration defaults to "mg por mL"; leaving concentration clears the "por" unit.
                      const esUiActual = magnitudDe(c.unidadMedidaId, unidades) === "ACTIVIDAD";
                      const patchUnidades =
                        modoExpresion === "CONCENTRACION" && c.modoExpresion !== "CONCENTRACION"
                          ? {
                              unidadMedidaId: esUiActual ? c.unidadMedidaId : unidadMgId || c.unidadMedidaId,
                              unidadReferenciaId: referenciaPorDefecto(item.unidadTotalId, unidades, unidadesTotal.mililitroId),
                            }
                          : modoExpresion === "CS" || modoExpresion === "CSP"
                            ? {
                                unidadReferenciaId: "",
                                ...(esUiActual ? { unidadMedidaId: c.unidadBaseId ?? "" } : {}),
                              }
                            : modoExpresion !== "CONCENTRACION"
                              ? { unidadReferenciaId: "" }
                              : {};
                      onActualizarComponente(itemIdx, compIdx, { modoExpresion, cantidad, ...patchUnidades });
                    }}
                    aria-label={`Componente ${compIdx + 1}: modo de expresión`}
                    className="input input-sm"
                  >
                    {/* V10 forbids concentration on capsular formas; keep if already present so it is not silently re-interpreted. */}
                    {MODOS_EXPRESION.filter((m) => m !== "CONCENTRACION" || !esFormaCapsular(item.formaFarmaceutica) || c.modoExpresion === "CONCENTRACION").map((m) => (
                      <option key={m} value={m}>
                        {MODO_EXPRESION_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </div>

                {c.modoExpresion === "TOTAL" || c.modoExpresion === "POR_DOSIS" || c.modoExpresion === "CONCENTRACION" ? (
                  <div className="field w-24">
                    <label htmlFor={`item-${itemIdx}-comp-${compIdx}-cant`} className="field-label">
                      {c.modoExpresion === "CONCENTRACION" ? "Valor" : "Cantidad"}
                    </label>
                    <NumeroInput
                      id={`item-${itemIdx}-comp-${compIdx}-cant`}
                      value={c.cantidad}
                      onValueChange={(valor) => onActualizarComponente(itemIdx, compIdx, { cantidad: valor })}
                      aria-label={`Componente ${compIdx + 1}: cantidad`}
                      className="input input-sm font-mono"
                    />
                  </div>
                ) : null}

                {/* "Por" hangs below Unidad so the main row stays bottom-aligned. */}
                <div className="relative w-36">
                  <div className="field">
                    <label htmlFor={`item-${itemIdx}-comp-${compIdx}-unidad`} className="field-label">
                      Unidad
                    </label>
                    <select
                      id={`item-${itemIdx}-comp-${compIdx}-unidad`}
                      name={`item-${itemIdx}-comp-${compIdx}-unidad`}
                      value={esPorcentaje(c) ? PORCENTAJE : c.unidadMedidaId}
                      onChange={(e) =>
                        onActualizarComponente(
                          itemIdx,
                          compIdx,
                          e.target.value === PORCENTAJE
                            ? { unidadReferenciaId: "", ...unidadDePorcentaje({ ...c, unidadReferenciaId: "" }) }
                            : {
                                unidadMedidaId: e.target.value,
                                ...(esPorcentaje(c) ? { unidadReferenciaId: referenciaPorDefecto(item.unidadTotalId, unidades, unidadesTotal.mililitroId) } : {}),
                              },
                        )
                      }
                      aria-label={`Componente ${compIdx + 1}: unidad`}
                      className="input input-sm"
                    >
                      <option value="">Elegir unidad</option>
                      {c.modoExpresion === "CONCENTRACION" ? <option value={PORCENTAJE}>% del total</option> : null}
                      <OpcionesUnidad
                        unidades={unidades.filter(
                          (u) =>
                            u.tipoMagnitud !== "ACTIVIDAD" ||
                            ((c.seDosificaEnUi ?? false) && c.modoExpresion !== "CS" && c.modoExpresion !== "CSP"),
                        )}
                      />
                    </select>
                  </div>

                  {c.modoExpresion === "CONCENTRACION" && !esPorcentaje(c) ? (
                    <div className="field absolute inset-x-0 top-full mt-2">
                      <label htmlFor={`item-${itemIdx}-comp-${compIdx}-por`} className="field-label">
                        Por
                      </label>
                      <select
                        id={`item-${itemIdx}-comp-${compIdx}-por`}
                        value={c.unidadReferenciaId}
                        onChange={(e) => onActualizarComponente(itemIdx, compIdx, { unidadReferenciaId: e.target.value })}
                        aria-label={`Componente ${compIdx + 1}: concentración por`}
                        className="input input-sm"
                      >
                        {/* V11: "por" unit must match total's magnitude. */}
                        {unidades
                          .filter((u) => (u.tipoMagnitud === "MASA" || u.tipoMagnitud === "VOLUMEN") && (u.tipoMagnitud === (magnitudDe(item.unidadTotalId, unidades) ?? u.tipoMagnitud) || u.id === c.unidadReferenciaId))
                          .map((u) => (
                            <option key={u.id} value={u.id}>
                              por {u.simbolo}
                            </option>
                          ))}
                      </select>
                    </div>
                  ) : null}
                </div>

                {item.componentes.length > 1 ? (
                  <div className="ml-auto flex items-center">
                    <button type="button" aria-label={`Quitar componente ${compIdx + 1}`} onClick={() => onQuitarComponente(itemIdx, compIdx)} className="btn btn-danger-ghost btn-sm btn-icon">
                      <Trash2 className="size-3.5" aria-hidden />
                    </button>
                  </div>
                ) : null}

                {importacion && c.sinMatch && c.drogaTexto ? (
                  <RecordarSinonimoSwitch
                    className="w-full"
                    texto={c.drogaTexto}
                    drogaNombre={c.drogaNombre}
                    checked={c.recordar ?? false}
                    disabled={!c.drogaId}
                    onChange={(recordar) => onActualizarComponente(itemIdx, compIdx, { recordar })}
                  />
                ) : null}
              </li>
            ))}
          </ol>

          <button type="button" onClick={() => agregarYEnfocar(() => onAgregarComponente(itemIdx), () => filaDeLista(`receta-componente-${itemIdx}`))} className="btn btn-ghost btn-sm mt-2">
            <Plus className="size-3.5" aria-hidden />
            Agregar componente
          </button>
        </div>
      </div>
    </fieldset>
  );
}
