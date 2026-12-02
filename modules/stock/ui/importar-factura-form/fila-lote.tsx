"use client";

import type { Dispatch, SetStateAction } from "react";
import { Plus, Trash2 } from "lucide-react";
import { NumeroInput } from "@/shared/ui/numero-input";
import { relacionConcentracionIngresada } from "@/shared/format/potencia";
import { DateInput } from "@/shared/ui/date-input";
import { Combobox, type ComboboxOption } from "@/shared/ui/combobox";
import { RecordarSinonimoSwitch } from "@/shared/ui/recordar-sinonimo-switch";
import { ToneBadge } from "@/shared/ui/status-badge";
import { CLASE_DROGA_LABELS, type ClaseDroga } from "@/modules/drogas/domain/droga";
import { sugerirClase } from "@/modules/drogas/domain/sugerir-clase";
import { numeroONull } from "@/shared/decimal/numero-ingresado";
import { formatNumero } from "@/shared/format/cantidad";
import { MENSAJE_CONCENTRACION_NO_ADMITIDA, parsearActividadOValor } from "../../domain/partida";
import { type LineaEditable, formatearMonto } from "./importar-factura.utils";
import type { AltaProducto, OpcionConMagnitud } from "./importar-factura-form";

export interface FilaLoteProps {
  l: LineaEditable;
  i: number;
  lineas: LineaEditable[];
  manual: boolean;
  unidades: OpcionConMagnitud[];
  drogas: OpcionConMagnitud[];
  alta: AltaProducto | null;
  setAlta: Dispatch<SetStateAction<AltaProducto | null>>;
  quitarLote: (indice: number) => void;
  actualizar: (indice: number, cambios: Partial<LineaEditable>) => void;
  elegirDroga: (indice: number, droga: ComboboxOption | null, magnitud?: string | null) => void;
  abrirAlta: (indice: number, texto: string) => void;
  puedeCrearProducto: boolean;
  buscarDrogas: (query: string) => Promise<readonly ComboboxOption[]>;
  magnitudDe: (drogaId: string | undefined) => string | null;
}

export function FilaLote({
  l,
  i,
  lineas,
  manual,
  unidades,
  drogas,
  alta,
  setAlta,
  quitarLote,
  actualizar,
  elegirDroga,
  abrirAlta,
  puedeCrearProducto,
  buscarDrogas,
  magnitudDe,
}: FilaLoteProps) {
  const magnitud = magnitudDe(l.droga?.value);
  const unidadesDeLaDroga = magnitud === null ? [] : unidades.filter((u) => u.tipoMagnitud === magnitud);
  const primeraDelProducto = lineas.findIndex((otra) => otra.codigo === l.codigo) === i;
  const clase = drogas.find((d) => d.id === l.droga?.value)?.clase as ClaseDroga | undefined;
  const sugerencia = l.droga ? null : sugerirClase(l.drogaTexto);

  return (
    <div data-fila="factura-linea" className={`@container flex flex-col gap-4 rounded border p-4 ${l.omitir ? "border-dashed border-zinc-200 bg-zinc-50" : "border-zinc-200"}`}>
      {manual ? (
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium text-zinc-900">Lote {i + 1}</p>
          {lineas.length > 1 ? (
            <button type="button" onClick={() => quitarLote(i)} className="btn btn-ghost btn-sm">
              <Trash2 className="size-4" aria-hidden />
              Quitar
            </button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className={`text-sm font-medium ${l.omitir ? "text-zinc-500 line-through" : "text-zinc-900"}`}>
            <span className="font-mono text-zinc-500">{l.codigo}</span> {l.descripcion}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-[0.8125rem] text-zinc-500">
              {[l.despacho ? `Despacho ${l.despacho}` : null, l.paisOrigen ? `Origen ${l.paisOrigen}` : null].filter(Boolean).join(" · ")}
            </p>
            <label className="toggle-switch min-h-0 text-[0.8125rem] text-zinc-600">
              <input
                type="checkbox"
                role="switch"
                checked={l.omitir}
                onChange={(e) => {
                  actualizar(i, { omitir: e.target.checked });
                  if (e.target.checked && alta?.indice === i) setAlta(null);
                }}
              />
              No ingresar al stock
            </label>
          </div>
        </div>
      )}
      {l.omitir ? null : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              {sugerencia && alta?.indice !== i ? (
                <div className="flex flex-wrap items-center gap-2 text-[0.8125rem] text-zinc-600">
                  {puedeCrearProducto ? (
                    <button type="button" onClick={() => abrirAlta(i, l.drogaTexto)} className="btn btn-secondary btn-sm">
                      <Plus className="size-4" aria-hidden />
                      Crear «{l.drogaTexto}»
                    </button>
                  ) : null}
                  <span>
                    Parece un {CLASE_DROGA_LABELS[sugerencia.clase].toLowerCase()} («{sugerencia.motivo}»).
                  </span>
                </div>
              ) : null}
              <Combobox
                id={`lineas.${i}.drogaId-buscar`}
                label="Droga"
                placeholder="Buscar insumo"
                name={`lineas.${i}.drogaId`}
                search={buscarDrogas}
                value={l.droga}
                onChange={(droga) => elegirDroga(i, droga)}
                actionOption={puedeCrearProducto ? { label: (q) => `Crear «${q || l.drogaTexto}»`, onSelect: (q) => abrirAlta(i, q) } : undefined}
              />
              {clase && clase !== "DROGA" ? (
                <p className="text-[0.8125rem] text-zinc-600">
                  <ToneBadge tone="neutral">{CLASE_DROGA_LABELS[clase]}</ToneBadge> Lleva stock y costo; no va al libro recetario.
                </p>
              ) : null}
              {!l.matcheada && l.droga && l.drogaTexto.trim() && primeraDelProducto ? (
                <RecordarSinonimoSwitch texto={l.drogaTexto} drogaNombre={l.droga.label} checked={l.recordar} onChange={(recordar) => actualizar(i, { recordar })} />
              ) : null}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="field">
                <label htmlFor={`lineas.${i}.lote`} className="field-label">
                  Lote
                </label>
                <input id={`lineas.${i}.lote`} name={`lineas.${i}.lote`} required value={l.lote} onChange={(e) => actualizar(i, { lote: e.target.value })} className="input font-mono" />
              </div>
              <div className="field">
                <label htmlFor={`lineas.${i}.fechaVencimiento`} className="field-label">
                  Vencimiento{clase && clase !== "DROGA" ? <span className="font-normal text-zinc-500"> (opc.: no vence)</span> : null}
                </label>
                <DateInput
                  id={`lineas.${i}.fechaVencimiento`}
                  name={`lineas.${i}.fechaVencimiento`}
                  precision="month"
                  value={l.fechaVencimiento}
                  onValueChange={(fechaVencimiento) => actualizar(i, { fechaVencimiento })}
                  required={!clase || clase === "DROGA"}
                />
              </div>
            </div>
          </div>
          <div className="grid gap-4 @sm:grid-cols-2 @xl:grid-cols-3 @3xl:grid-cols-5">
            {(() => {
              // A droga dosed in U.I. asks HOW the lot comes in first, then the certificate's figure, then how much powder
              // entered: the DOM order is the visual and tab order. Unmarked drogas keep the original order.
              const esDrogaUi = drogas.find((d) => d.id === l.droga?.value)?.seDosificaEnUi === true;
              const campoCantidad = (
                <div className="field">
                  <label htmlFor={`lineas.${i}.cantidadCompra`} className="field-label">
                    Cantidad
                  </label>
                  <NumeroInput
                    id={`lineas.${i}.cantidadCompra`}
                    name={`lineas.${i}.cantidadCompra`}
                    required
                    value={l.cantidad}
                    onValueChange={(valor) => actualizar(i, { cantidad: valor })}
                    className="input font-mono"
                  />
                </div>
              );
              const campoUnidad = (
                <div className="field">
                  <label htmlFor={`lineas.${i}.unidadCompraId`} className="field-label">
                    Unidad
                  </label>
                  <select
                    id={`lineas.${i}.unidadCompraId`}
                    name={`lineas.${i}.unidadCompraId`}
                    required
                    disabled={magnitud === null}
                    value={l.unidadCompraId}
                    onChange={(e) => actualizar(i, { unidadCompraId: e.target.value })}
                    className="input"
                  >
                    <option value="">{magnitud === null ? "Elegí la droga" : l.unidadTexto ? `Unidad (${l.unidadTexto})` : "Unidad"}</option>
                    {unidadesDeLaDroga.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.label}
                      </option>
                    ))}
                  </select>
                </div>
              );
              const campoPrecio = (
                <div className="field">
                  <label htmlFor={`lineas.${i}.precioUnitario`} className="field-label">
                    Precio por {unidades.find((u) => u.id === l.unidadCompraId)?.simbolo ?? "unidad"}
                  </label>
                  <NumeroInput
                    id={`lineas.${i}.precioUnitario`}
                    name={`lineas.${i}.precioUnitario`}
                    required
                    value={l.precioUnitario}
                    onValueChange={(valor) => actualizar(i, { precioUnitario: valor })}
                    aria-describedby="precioUnitario-ayuda"
                    className="input font-mono"
                  />
                  {esDrogaUi && l.tipoIngreso === "UI" ? <p className="field-help">Precio del polvo por unidad de compra, no por U.I.</p> : null}
                </div>
              );
              const campoPureza = (
                <div className="field">
                  <label htmlFor={`lineas.${i}.potenciaDeclarada`} className="field-label">
                    Pureza (%)<span className="font-normal text-zinc-500"> (opc.)</span>
                  </label>
                  <NumeroInput
                    id={`lineas.${i}.potenciaDeclarada`}
                    name={`lineas.${i}.potenciaDeclarada`}
                    value={l.potenciaDeclarada}
                    onValueChange={(valor) => actualizar(i, { potenciaDeclarada: valor })}
                    title="Un extracto 3:1 es 300"
                    className="input font-mono"
                  />
                  {relacionConcentracionIngresada(l.potenciaDeclarada) === null ? null : drogas.find((d) => d.id === l.droga?.value)?.admiteConcentracion ? (
                    <p className="field-help font-medium">Concentración {relacionConcentracionIngresada(l.potenciaDeclarada)}</p>
                  ) : (
                    <p className="field-help text-red-600 dark:text-red-400">{MENSAJE_CONCENTRACION_NO_ADMITIDA}</p>
                  )}
                </div>
              );
              if (!esDrogaUi) {
                return (
                  <>
                    {campoCantidad}
                    {campoUnidad}
                    {campoPrecio}
                    {campoPureza}
                  </>
                );
              }
              const actividadParsed = l.actividadDeclarada.trim() ? parsearActividadOValor(l.actividadDeclarada) : null;
              return (
                <>
                  <div className="field">
                    <label htmlFor={`lineas.${i}.tipoIngreso`} className="field-label">
                      Cómo ingresa
                    </label>
                    <select
                      id={`lineas.${i}.tipoIngreso`}
                      name={`lineas.${i}.tipoIngreso`}
                      required
                      value={l.tipoIngreso}
                      onChange={(e) => {
                        const valor = e.target.value as "" | "GRAMOS" | "UI";
                        actualizar(i, {
                          tipoIngreso: valor,
                          potenciaDeclarada: valor === "UI" ? "" : l.potenciaDeclarada,
                          actividadDeclarada: valor === "GRAMOS" ? "" : l.actividadDeclarada,
                        });
                      }}
                      className="input"
                    >
                      <option value="">Elegí…</option>
                      <option value="GRAMOS">En gramos (pureza %)</option>
                      <option value="UI">En U.I.</option>
                    </select>
                  </div>
                  {l.tipoIngreso === "UI" ? (
                    <div className="field">
                      <label htmlFor={`lineas.${i}.actividadDeclarada`} className="field-label">
                        Actividad (U.I.)
                      </label>
                      <input
                        id={`lineas.${i}.actividadDeclarada`}
                        name={`lineas.${i}.actividadDeclarada`}
                        required
                        placeholder="ej. 1000 U.I. cada 10 g"
                        value={l.actividadDeclarada}
                        onChange={(e) => actualizar(i, { actividadDeclarada: e.target.value })}
                        className="input font-mono"
                      />
                      {actividadParsed ? (
                        <p className="field-help font-mono">
                          {actividadParsed.ok ? `= ${formatNumero(actividadParsed.uiPorGramo)} U.I./g` : actividadParsed.mensaje}
                        </p>
                      ) : null}
                    </div>
                  ) : l.tipoIngreso === "GRAMOS" ? (
                    campoPureza
                  ) : null}
                  {campoCantidad}
                  {campoUnidad}
                  {campoPrecio}
                </>
              );
            })()}
            <div className="field">
              <label htmlFor={`lineas.${i}.numeroValeAdquisicion`} className="field-label">
                Vale<span className="font-normal text-zinc-500"> (controladas)</span>
              </label>
              <input
                id={`lineas.${i}.numeroValeAdquisicion`}
                name={`lineas.${i}.numeroValeAdquisicion`}
                value={l.numeroValeAdquisicion}
                onChange={(e) => actualizar(i, { numeroValeAdquisicion: e.target.value })}
                className="input font-mono"
              />
            </div>
          </div>
          {manual ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="field">
                <label htmlFor={`lineas.${i}.despachoImportacion`} className="field-label">
                  Despacho de importación<span className="font-normal text-zinc-500"> (opc.)</span>
                </label>
                <input
                  id={`lineas.${i}.despachoImportacion`}
                  name={`lineas.${i}.despachoImportacion`}
                  maxLength={200}
                  value={l.despacho ?? ""}
                  onChange={(e) => actualizar(i, { despacho: e.target.value || null })}
                  className="input font-mono"
                />
              </div>
              <div className="field">
                <label htmlFor={`lineas.${i}.paisOrigen`} className="field-label">
                  País de origen<span className="font-normal text-zinc-500"> (opc.)</span>
                </label>
                <input
                  id={`lineas.${i}.paisOrigen`}
                  name={`lineas.${i}.paisOrigen`}
                  maxLength={200}
                  value={l.paisOrigen ?? ""}
                  onChange={(e) => actualizar(i, { paisOrigen: e.target.value || null })}
                  className="input"
                />
              </div>
            </div>
          ) : null}
          {/* Always computed from the form's own cantidad x precio (never the PDF's importe): a scale error shows here at once. */}
          <p className="text-sm text-zinc-600">
            Importe del lote:{" "}
            <span className="font-mono font-semibold text-zinc-900">
              {numeroONull(l.cantidad) !== null && numeroONull(l.precioUnitario) !== null
                ? `$ ${formatearMonto(Number(numeroONull(l.cantidad)) * Number(numeroONull(l.precioUnitario)))}`
                : "—"}
            </span>
          </p>
        </>
      )}
    </div>
  );
}
