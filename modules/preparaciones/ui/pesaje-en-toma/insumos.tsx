"use client";

import { useId, useMemo } from "react";
import { Plus, Trash2 } from "lucide-react";
import { AYUDA_NUMERO } from "@/shared/decimal/numero-ingresado";
import { NumeroInput } from "@/shared/ui/numero-input";
import { agregarYEnfocar, filaDeLista } from "@/shared/ui/enfocar-al-agregar";
import { Combobox, filtrarOpciones, type ComboboxOption } from "@/shared/ui/combobox";
import { cantidadValida } from "../linea-pantalla.utils";
import { CLAVE_INSUMOS, drogasUsadasPorOtras, usePesaje, type FilaInsumo } from "./pesaje-contexto";
import { TextoSinStock } from "./pesaje-tabla";
import { faltanteDeStock } from "./pesaje.utils";

export function FilasInsumos({ columnas }: { columnas: number }) {
  const { insumos } = usePesaje();
  if (!insumos) return null;

  return (
    <>
      {insumos.filas.map((fila) => (
        // Stacked card below md, like FilaExcipiente: a native table-row inside the block tbody overflows the phone width.
        <tr key={fila.clave} className="block border-t border-zinc-200 px-3 py-3 md:table-row md:border-b-0 md:p-0">
          <td className="block p-0 pb-1.5 align-top font-medium text-zinc-900 md:table-cell md:px-3 md:py-1.5">{fila.tipo === "MATERIAL" ? "Material" : "Insumo"}</td>
          <td colSpan={columnas - 2} className="block p-0 align-top md:table-cell md:px-3 md:py-1.5">
            <BuscadorInsumo fila={fila} />
          </td>
          <td className="block p-0 pt-2.5 text-left align-top md:table-cell md:px-3 md:py-1.5 md:text-right">
            <CantidadInsumo fila={fila} />
          </td>
        </tr>
      ))}
      <tr>
        <td colSpan={columnas} className="px-3 py-1">
          <AgregarInsumo />
        </td>
      </tr>
    </>
  );
}

export function AgregarInsumo() {
  const { insumos, guardados } = usePesaje();
  if (!insumos) return null;
  const guardado = guardados[CLAVE_INSUMOS];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      {insumos.opciones.length > 0 ? (
        <button type="button" onClick={() => agregarYEnfocar(insumos.agregar, () => filaDeLista("insumo"))} className="btn btn-ghost btn-sm">
          <Plus className="size-3.5" aria-hidden />
          Agregar insumo
        </button>
      ) : null}
      <span className="text-zinc-500" aria-live="polite">
        {guardado?.estado === "error" ? <span className="text-red-700 dark:text-red-300">{guardado.mensaje}</span> : guardado?.estado === "guardando" ? "Guardando…" : guardado?.estado === "guardado" ? "Guardado" : null}
      </span>
    </div>
  );
}

export function BuscadorInsumo({ fila, flotante = false }: { fila: FilaInsumo; flotante?: boolean }) {
  const { insumos, excipiente } = usePesaje();
  const todas = insumos?.opciones;
  const usadas = drogasUsadasPorOtras(insumos?.filas ?? [], fila.clave, excipiente?.drogaId ?? null);
  const opciones = useMemo(() => {
    const excluidas = new Set(usadas.split(","));
    return (todas ?? []).filter((o) => o.clase === "MATERIAL" && !excluidas.has(o.id));
  }, [todas, usadas]);
  const buscar = useMemo(() => filtrarOpciones(opciones.map((o) => ({ value: o.id, label: o.nombre, sinonimos: o.sinonimos }))), [opciones]);
  if (!insumos) return null;
  const elegido = insumos.opciones.find((o) => o.id === fila.drogaId) ?? null;
  const valor: ComboboxOption | null = elegido ? { value: elegido.id, label: elegido.nombre } : null;
  const esMaterial = fila.tipo === "MATERIAL";
  const sinOpciones = !insumos.opciones.some((o) => o.clase === "MATERIAL");

  return (
    <div data-fila="insumo" className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        {sinOpciones ? (
          <p className="text-xs text-zinc-500">No hay materiales en el catálogo de drogas.</p>
        ) : (
          <Combobox
            label={esMaterial ? "Material utilizado" : "Insumo adicional"}
            hideLabel
            size="sm"
            placeholder={esMaterial ? (insumos.capsulas ? "Buscá el tipo de cápsula (opcional)" : "Buscá el material (opcional)") : "Buscá el material (ej. el envase)"}
            floating={flotante}
            value={valor}
            onChange={(opcion) => insumos.setDroga(fila.clave, opcion ? opcion.value : null)}
            search={buscar}
          />
        )}
      </div>
      {esMaterial ? null : (
        <button type="button" onClick={() => insumos.quitar(fila.clave)} aria-label="Quitar este insumo" className="btn btn-danger-ghost btn-sm btn-icon">
          <Trash2 className="size-3.5" aria-hidden />
        </button>
      )}
    </div>
  );
}

export function CantidadInsumo({ fila }: { fila: FilaInsumo }) {
  const { insumos, guardar } = usePesaje();
  const id = useId();
  if (!insumos) return null;
  const elegido = insumos.opciones.find((o) => o.id === fila.drogaId) ?? null;
  if (!elegido && !(fila.tipo === "MATERIAL" && insumos.capsulas)) return null;
  const faltaCantidad = elegido !== null && cantidadValida(fila.cantidad) === null;
  const sinStock = elegido !== null && faltanteDeStock(elegido.disponible, cantidadValida(fila.cantidad)) !== null;
  const etiqueta = elegido ? `${elegido.nombre} (${elegido.unidadSimbolo})` : "las cápsulas";

  return (
    <div className="ml-auto flex flex-col items-end gap-1">
      <div className="flex items-center gap-1.5">
        <NumeroInput
          id={id}
          value={fila.cantidad}
          onValueChange={(valor) => insumos.setCantidad(fila.clave, valor)}
          onBlur={() => guardar(CLAVE_INSUMOS)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              guardar(CLAVE_INSUMOS);
            }
          }}
          aria-label={`Cantidad de ${etiqueta}`}
          aria-invalid={faltaCantidad || sinStock ? true : undefined}
          aria-describedby={`${id}-ayuda`}
          title={AYUDA_NUMERO}
          className="input h-8 w-24 py-0 text-right font-mono"
        />
        <span className="w-6 text-xs text-zinc-500">{elegido?.unidadSimbolo}</span>
      </div>
      <p id={`${id}-ayuda`} className="text-right text-xs text-zinc-500" aria-live="polite">
        {faltaCantidad ? <span className="block text-amber-700 dark:text-amber-300">Ingresá la cantidad.</span> : null}
        {sinStock && elegido ? <TextoSinStock disponible={elegido.disponible} simbolo={elegido.unidadSimbolo} /> : null}
        {elegido ? null : <span className="block whitespace-nowrap">Elegí la cápsula para descontarla.</span>}
      </p>
    </div>
  );
}
