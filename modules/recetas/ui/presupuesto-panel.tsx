"use client";

/** Live debounced price preview and 80 mm quote ticket print (openspec/specs/presupuesto-receta/spec.md); never blocks submit. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Printer } from "lucide-react";
import { presupuestarRecetaAction } from "./actions";
import type { PresupuestoState } from "./action-state";
import { MENSAJE_SIN_REGLA_PRECIO, itemsListosParaPresupuesto } from "../domain/presupuesto";
import type { FuenteCostoLinea, ItemPresupuestable } from "../domain/presupuesto";
import { formatNumero } from "@/shared/format/cantidad";
import { PagoSwitch, type PagoPanel } from "./pago-switch";

const DEBOUNCE_MS = 600;

function precio(valor: string): string {
  return `$${formatNumero(valor, 2)}`;
}

function Badge({ children }: { children: ReactNode }) {
  return (
    <span className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
      {children}
    </span>
  );
}

function proveedorDe(fuentes: FuenteCostoLinea[] | undefined, drogaNombre: string): string | undefined {
  const fuente = fuentes?.find((f) => f.drogaNombre === drogaNombre && (f.fuente === "PROVEEDOR" || f.fuente === "FORMULA"));
  return fuente ? (fuente.proveedorNombre ?? "") : undefined;
}

function textoFuente(f: FuenteCostoLinea): string {
  if (f.fuente === "PROVEEDOR") return `costo de proveedor${f.proveedorNombre ? ` (${f.proveedorNombre})` : ""}`;
  if (f.fuente === "FORMULA") return "costo desde su fórmula";
  return "costo de partidas";
}

export interface DatosCotizacion {
  paciente: string;
  medico: string;
}

/** Posts draft in a temporary form outside receta `<form>` (forms cannot nest) within the click to avoid popup blockers. */
function imprimirCotizacion(itemsJson: string, datos: DatosCotizacion) {
  const form = document.createElement("form");
  form.method = "post";
  form.action = "/api/recetas/cotizacion/pdf";
  form.target = "_blank";
  for (const [name, value] of Object.entries({ itemsJson, paciente: datos.paciente, medico: datos.medico })) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
  form.remove();
}

export function PresupuestoPanel({
  items,
  pago,
  cotizacion,
  puedeVerPrecio = true,
  puedeVerCosto = false,
}: {
  items: ItemPresupuestable[];
  pago?: PagoPanel;
  cotizacion?: DatosCotizacion;
  puedeVerPrecio?: boolean;
  puedeVerCosto?: boolean;
}) {
  const itemsJson = JSON.stringify(items);
  const listos = itemsListosParaPresupuesto(items);
  // Keeps last computed answer visible (marked updating) until the next arrives.
  const [ultimo, setUltimo] = useState<{ json: string; respuesta: PresupuestoState } | null>(null);
  const [calculando, setCalculando] = useState(false);
  const ultimaSolicitud = useRef(0);
  const resultado = ultimo?.respuesta ?? null;

  const calcular = useCallback(async (json: string) => {
    const solicitud = ++ultimaSolicitud.current;
    setCalculando(true);
    let respuesta: PresupuestoState;
    try {
      respuesta = await presupuestarRecetaAction(json);
    } catch {
      respuesta = { status: "error", message: "No se pudo calcular el presupuesto." };
    }
    // Discard stale response if a newer request was sent.
    if (solicitud !== ultimaSolicitud.current) return;
    setUltimo({ json, respuesta });
    setCalculando(false);
  }, []);

  useEffect(() => {
    if (!listos) {
      // Invalidate in-flight requests when draft becomes incomplete.
      ultimaSolicitud.current++;
      return;
    }
    const timer = setTimeout(() => void calcular(itemsJson), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [itemsJson, listos, calcular]);

  const totalVisible = listos && resultado?.status === "success" && resultado.presupuesto.ok && resultado.presupuesto.total !== undefined ? resultado.presupuesto.total : null;
  // Only allow printing a complete, up-to-date price matching the current draft.
  const puedeImprimir = totalVisible !== null && ultimo?.json === itemsJson && resultado?.status === "success" && resultado.presupuesto.ok && resultado.presupuesto.totalCompleto;
  const titulo = puedeVerCosto && puedeVerPrecio ? "Costo y precio" : puedeVerCosto ? "Costo con IVA" : "Precio";

  return (
    <section aria-labelledby="presupuesto-heading" aria-live="polite" className="card p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 id="presupuesto-heading" className="text-lg font-medium">
          {titulo}
        </h2>
        <button type="button" onClick={() => void calcular(itemsJson)} disabled={!listos || (calculando && ultimo?.json === itemsJson)} className="btn btn-secondary btn-sm">
          {listos && calculando ? "Calculando…" : "Recalcular"}
        </button>
      </div>
      {listos && ultimo !== null && ultimo.json !== itemsJson ? <p className="mb-1 text-xs text-zinc-500">Actualizando con los últimos cambios…</p> : null}

      {!listos ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Completá la droga, la unidad y la cantidad de cada componente para ver el {puedeVerPrecio ? "precio" : "costo"}.
        </p>
      ) : resultado === null ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">Calculando…</p>
      ) : resultado.status === "error" ? (
        <p role="alert" className="text-sm text-red-600">
          {resultado.message}
        </p>
      ) : !resultado.presupuesto.ok ? (
        <p role="alert" className="text-sm text-red-600">
          {resultado.presupuesto.mensaje}
        </p>
      ) : (
        <>
          {resultado.presupuesto.sinReglaPrecio ? (
            <p role="status" className="mb-3 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
              {MENSAJE_SIN_REGLA_PRECIO}
            </p>
          ) : null}
          {resultado.presupuesto.faltantesReceta.length > 0 ? (
            <div role="alert" className="mb-3 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
              <ul className="list-disc pl-5">
                {resultado.presupuesto.faltantesReceta.map((f) => (
                  <li key={f.drogaNombre} className="font-medium">
                    {f.mensaje}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="mb-2 flex flex-col gap-0.5">
            {resultado.presupuesto.totalCostoConIva !== undefined ? (
              <p className="text-sm text-zinc-700 dark:text-zinc-300">
                Costo con IVA: <span className="font-semibold tabular-nums">{precio(resultado.presupuesto.totalCostoConIva)}</span>
                {resultado.presupuesto.total === undefined && !resultado.presupuesto.totalCompleto ? (
                  <span className="ml-2 text-xs font-normal text-zinc-600 dark:text-zinc-400">(sin los ítems que no se pudieron calcular)</span>
                ) : null}
              </p>
            ) : null}
            {resultado.presupuesto.total !== undefined ? (
              <p className="text-2xl font-semibold tabular-nums">
                {resultado.presupuesto.totalCostoConIva !== undefined ? <span className="mr-1.5 text-base font-medium text-zinc-700 dark:text-zinc-300">Precio:</span> : null}
                {precio(resultado.presupuesto.total)}
                {!resultado.presupuesto.totalCompleto ? <span className="ml-2 text-sm font-normal text-zinc-600 dark:text-zinc-400">(sin los ítems que no se pudieron calcular)</span> : null}
              </p>
            ) : null}
          </div>
          <ul className="flex flex-col gap-1 text-sm">
            {resultado.presupuesto.items.map((item) => (
              <li key={item.indice} className="flex flex-wrap items-center gap-2">
                <span className="font-medium">Ítem {item.indice}:</span>
                {item.ok ? (
                  <>
                    {item.costoConIva !== undefined ? (
                      <span className="flex flex-col text-xs leading-tight tabular-nums">
                        <span className="text-zinc-600 dark:text-zinc-400">Costo con IVA: {precio(item.costoConIva)}</span>
                        {item.precioFinal !== undefined ? <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">Precio: {precio(item.precioFinal)}</span> : null}
                      </span>
                    ) : item.precioFinal !== undefined ? (
                      <span className="tabular-nums">{precio(item.precioFinal)}</span>
                    ) : null}
                    {item.esParcial ? <Badge>Parcial: {item.enraseManual.join(", ")} se completa al preparar</Badge> : null}
                    {item.faltantes.map((f) =>
                      proveedorDe(item.fuentes, f.drogaNombre) !== undefined ? (
                        // Costed from a proveedor: cost is complete, shortage is informational only.
                        <span key={f.drogaNombre} className="text-xs text-zinc-600 dark:text-zinc-400">
                          Sin stock suficiente para prepararla: {f.drogaNombre} (faltan {formatNumero(f.cantidad, 3)} {f.unidadSimbolo})
                        </span>
                      ) : (
                        <Badge key={f.drogaNombre}>
                          Falta stock: {f.drogaNombre} (faltan {formatNumero(f.cantidad, 3)} {f.unidadSimbolo})
                        </Badge>
                      ),
                    )}
                    {item.fuentes ? (
                      <span className="basis-full text-xs text-zinc-600 dark:text-zinc-400">
                        {item.fuentes.map((f, i) => (
                          <span key={f.drogaNombre}>
                            {i > 0 ? " · " : null}
                            {f.drogaNombre}: {textoFuente(f)}
                          </span>
                        ))}
                      </span>
                    ) : null}
                  </>
                ) : (
                  <span className="text-red-600">{item.mensaje}</span>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-zinc-500">Precio orientativo con el stock y la regla de precios de hoy; los ítems se cubren en orden con el mismo stock. No reserva stock ni guarda nada (otras recetas pendientes no se descuentan).</p>
        </>
      )}
      {cotizacion ? (
        <button
          type="button"
          onClick={() => imprimirCotizacion(itemsJson, cotizacion)}
          disabled={!puedeImprimir}
          title={puedeImprimir ? undefined : "Disponible cuando el precio de todos los ítems está calculado."}
          className="btn btn-secondary btn-sm mt-3"
        >
          <Printer className="size-4" aria-hidden />
          Imprimir cotización
        </button>
      ) : null}
      {pago ? <PagoSwitch pago={pago} total={totalVisible} /> : null}
    </section>
  );
}
