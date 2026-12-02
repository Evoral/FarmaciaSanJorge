"use client";

import { useId, useMemo } from "react";
import { formatNumero } from "@/shared/format/cantidad";
import { AYUDA_NUMERO } from "@/shared/decimal/numero-ingresado";
import { NumeroInput } from "@/shared/ui/numero-input";
import { Combobox, filtrarOpciones, type ComboboxOption } from "@/shared/ui/combobox";
import { avisoExcipienteUi, textoDesglosePorUnidad } from "../../domain/excipiente-por-unidad";
import { cantidadValida } from "../linea-pantalla.utils";
import { CLAVE_EXCIPIENTE, usePesaje } from "./pesaje-contexto";
import { TextoSinStock } from "./pesaje-tabla";
import { excipienteAPesar, faltanteDeStock, lineasConPesoFisico } from "./pesaje.utils";

export function FilaExcipiente({ columnas }: { columnas: number }) {
  const { excipiente } = usePesaje();
  if (!excipiente) return null;
  const tieneElegido = excipiente.opciones.some((o) => o.id === excipiente.drogaId);

  return (
    <tr className="block border-t border-zinc-200 px-3 py-3 md:table-row md:p-0">
      <td className="block p-0 pb-1.5 align-top font-medium text-zinc-900 md:table-cell md:px-3 md:py-1.5">Excipiente</td>
      <td colSpan={columnas - 2} className="block p-0 align-top md:table-cell md:px-3 md:py-1.5">
        <BuscadorExcipiente flotante />
      </td>
      <td className={`${tieneElegido ? "block pt-2.5" : "hidden"} p-0 text-left align-top md:table-cell md:px-3 md:py-1.5 md:text-right`}>
        <span className="mb-1 block font-sans text-[11px] font-medium uppercase tracking-wider text-zinc-500 md:hidden">Cantidad real pesada</span>
        <CantidadExcipiente />
      </td>
    </tr>
  );
}

export function BuscadorExcipiente({ flotante = false }: { flotante?: boolean }) {
  const { excipiente } = usePesaje();
  const opciones = excipiente?.opciones;
  const buscar = useMemo(() => filtrarOpciones((opciones ?? []).map((o) => ({ value: o.id, label: o.nombre, sinonimos: o.sinonimos }))), [opciones]);
  if (!excipiente) return null;
  const elegido = excipiente.opciones.find((o) => o.id === excipiente.drogaId) ?? null;
  const valor: ComboboxOption | null = elegido ? { value: elegido.id, label: elegido.nombre } : null;

  return excipiente.opciones.length === 0 ? (
    <p className="text-xs text-zinc-500">No hay excipientes en el catálogo de drogas.</p>
  ) : (
    <Combobox
      label="Excipiente utilizado"
      hideLabel
      size="sm"
      placeholder="Buscá el excipiente (opcional)"
      floating={flotante}
      value={valor}
      onChange={(opcion) => excipiente.setDroga(opcion ? opcion.value : null)}
      search={buscar}
    />
  );
}

export function CantidadExcipiente() {
  const { excipiente, guardar, guardados, datos, planes } = usePesaje();
  const id = useId();
  if (!excipiente) return null;
  const elegido = excipiente.opciones.find((o) => o.id === excipiente.drogaId) ?? null;
  if (!elegido) return null;
  const guardado = guardados[CLAVE_EXCIPIENTE];
  const faltaCantidad = cantidadValida(excipiente.cantidad) === null;
  const unidades = excipiente.porUnidad ? excipiente.unidades : null;
  const lineasConPeso = lineasConPesoFisico(datos.lineas, planes);
  const aPesar = excipienteAPesar(excipiente, lineasConPeso);
  const avisoUi = avisoExcipienteUi(lineasConPeso);
  const simbolo = elegido.unidadSimbolo;
  const sinStock = aPesar ? faltanteDeStock(elegido.disponible, aPesar.total) !== null : false;

  // 18rem definite width so the table cell does not squeeze it; never wider than its container.
  return (
    <div className="flex w-72 max-w-full flex-col gap-1.5 text-left md:ml-auto">
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="shrink-0 whitespace-nowrap text-xs font-medium text-zinc-700">
          {unidades ? `Peso de un${unidades.singular.endsWith("a") ? "a" : ""} ${unidades.singular}` : "Peso total del preparado"}
        </label>
        <div className="relative min-w-0 flex-1">
          <NumeroInput
            id={id}
            value={excipiente.cantidad}
            onValueChange={(valor) => excipiente.setCantidad(valor)}
            onBlur={() => guardar(CLAVE_EXCIPIENTE)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                guardar(CLAVE_EXCIPIENTE);
              }
            }}
            aria-label={`${unidades ? `Peso por ${unidades.singular}` : "Peso total del preparado"} (${simbolo}), ${elegido.nombre} c.s.p.`}
            aria-invalid={faltaCantidad || sinStock || guardado?.estado === "error" ? true : undefined}
            aria-describedby={`${id}-ayuda`}
            title={AYUDA_NUMERO}
            className="input input-sm w-full pr-9 text-right font-mono"
          />
          <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-xs text-zinc-500">{simbolo}</span>
        </div>
      </div>
      {excipiente.unidades !== null ? (
        <div role="group" aria-label="Cómo se carga el excipiente" className="grid grid-cols-2 overflow-hidden rounded-md border border-zinc-400 text-sm">
          {[
            { valor: false, texto: "Total (c.s.p.)" },
            { valor: true, texto: `Por ${excipiente.unidades.singular}` },
          ].map((modo) => (
            <button
              key={modo.texto}
              type="button"
              aria-pressed={(unidades !== null) === modo.valor}
              onClick={() => {
                if ((unidades !== null) !== modo.valor) excipiente.setPorUnidad(modo.valor);
              }}
              className={(unidades !== null) === modo.valor ? "bg-zinc-900 px-2 py-1 text-center font-medium text-white" : "bg-white px-2 py-1 text-center text-zinc-700 hover:bg-zinc-50"}
            >
              {modo.texto}
            </button>
          ))}
        </div>
      ) : null}
      <div id={`${id}-ayuda`} className="text-xs text-zinc-500" aria-live="polite">
        {sinStock ? <TextoSinStock disponible={elegido.disponible} simbolo={simbolo} /> : null}
        {aPesar && aPesar.drogas !== null && aPesar.total.greaterThan(0) ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
            <dt>Drogas</dt>
            <dd className="text-right font-mono tabular-nums">
              − {formatNumero((unidades ? aPesar.drogas.dividedBy(unidades.cantidad) : aPesar.drogas).toDecimalPlaces(6).toString())} {simbolo}
              {unidades ? ` por ${unidades.singular}` : ""}
            </dd>
            <dt className="font-medium text-zinc-900">A pesar</dt>
            <dd className="text-right font-mono font-medium tabular-nums text-zinc-900">
              {formatNumero(aPesar.total.toString())} {simbolo}
            </dd>
            {unidades && aPesar.porUnidad ? (
              <dd className="col-span-2 text-right">{textoDesglosePorUnidad(aPesar.porUnidad, simbolo, unidades.cantidad, unidades.plural)}</dd>
            ) : null}
          </dl>
        ) : null}
        {aPesar && aPesar.drogas === null ? (
          <p className={avisoUi ? "text-amber-700 dark:text-amber-300" : undefined}>
            {avisoUi ?? "Las drogas no están todas en peso: no se restan."} A pesar:{" "}
            <span className="font-mono font-medium text-zinc-900">
              {formatNumero(aPesar.total.toString())} {simbolo}
            </span>
          </p>
        ) : null}
        {aPesar && aPesar.drogas !== null && !aPesar.total.greaterThan(0) ? (
          <p className="text-amber-700 dark:text-amber-300">
            El peso cargado no alcanza para las drogas ({formatNumero((unidades ? aPesar.drogas.dividedBy(unidades.cantidad) : aPesar.drogas).toDecimalPlaces(6).toString())} {simbolo}
            {unidades ? ` por ${unidades.singular}` : ""}).
          </p>
        ) : null}
        {faltaCantidad ? <p className="text-amber-700 dark:text-amber-300">Ingresá la cantidad.</p> : null}
        {guardado?.estado === "error" ? (
          <p className="text-red-700 dark:text-red-300">{guardado.mensaje}</p>
        ) : guardado?.estado === "guardando" ? (
          <p className="md:text-right">Guardando…</p>
        ) : guardado?.estado === "guardado" ? (
          <p className="md:text-right">Guardado</p>
        ) : null}
      </div>
    </div>
  );
}
