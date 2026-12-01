"use client";

import { useId } from "react";
import { CircleAlert, Plus, Trash2 } from "lucide-react";
import { Decimal } from "@/shared/decimal";
import { convertirCantidad } from "@/shared/decimal/convertir-unidad";
import { formatNumero } from "@/shared/format/cantidad";
import { AYUDA_NUMERO } from "@/shared/decimal/numero-ingresado";
import { NumeroInput } from "@/shared/ui/numero-input";
import { agregarYEnfocar } from "@/shared/ui/enfocar-al-agregar";
import { ToneBadge } from "@/shared/ui/status-badge";
import { ordenarParaConsumo } from "@/modules/stock/domain/reparto";
import type { LineaPantalla } from "../../application/datos-confirmacion";
import type { LineaDeFichaToma } from "../../application/get-toma-receta";
import { precisionDeLinea, sugerenciaPesadaReal, unidadDePesada } from "../../domain/pesada-real";
import { partidasCompatiblesConLinea } from "../../domain/reparto-linea";
import { AvisoBajoLaBalanza } from "../aviso-bajo-la-balanza";
import type { PesadaDeLinea } from "../linea-pantalla.utils";
import { CantidadFicha, LotesVencidos, Vacio, conExceso } from "../lineas-ficha-tabla";
import { reservarStockAction } from "../actions";
import { usePesaje } from "./pesaje-contexto";
import { FilaExcipiente } from "./excipiente";
import { FilasInsumos } from "./insumos";
import { etiquetaLote } from "./pesaje.utils";

export function PesajeTabla({ lineasFicha }: { lineasFicha: readonly LineaDeFichaToma[] }) {
  const { datos } = usePesaje();
  const exceso = conExceso(lineasFicha);
  const columnas = exceso ? 5 : 4;
  return (
    <div className="table-wrap">
      <table className="data-table block md:table">
        <caption className="sr-only">Líneas de pesaje</caption>
        <thead className="hidden md:table-header-group">
          <tr>
            <th scope="col" className="px-3 py-2">
              Droga
            </th>
            <th scope="col" className="px-3 py-2 text-right">
              Teórica
            </th>
            {exceso ? (
              <th scope="col" className="px-3 py-2 text-right">
                Exceso %
              </th>
            ) : null}
            <th scope="col" className="px-3 py-2 text-right">
              A pesar
            </th>
            <th scope="col" className="px-3 py-2 text-right">
              Cantidad real pesada
            </th>
          </tr>
        </thead>
        <tbody className="block md:table-row-group">
          {datos.lineas.map((linea, indice) => (
            <FilasLinea key={linea.id} linea={linea} indice={indice} ficha={lineasFicha.find((l) => l.orden === linea.orden)} exceso={exceso} columnas={columnas} />
          ))}
          <FilaExcipiente columnas={columnas} />
          <FilasInsumos columnas={columnas} />
        </tbody>
      </table>
      <p className="border-t border-zinc-100 px-3 py-2 text-xs text-zinc-500">{AYUDA_NUMERO}</p>
    </div>
  );
}

function FilasLinea({
  linea,
  indice,
  ficha,
  exceso,
  columnas,
}: {
  linea: LineaPantalla;
  indice: number;
  ficha: LineaDeFichaToma | undefined;
  exceso: boolean;
  columnas: number;
}) {
  const { datos, elegidas, planes, pesadas, motivos, equivalenciaManuales, setLotes, setEquivalenciaManual, setMotivo, guardar } = usePesaje();
  const plan = planes[indice]!;
  const pesada = pesadas[indice] ?? null;
  const lotes = elegidas[linea.id] ?? [];
  const esEquivalenciaManual = Boolean(equivalenciaManuales[linea.id]);
  const esManual = linea.esEnraseManual || esEquivalenciaManual;
  const esActividad = linea.unidad.tipoMagnitud === "ACTIVIDAD";
  const candidatas = esManual ? linea.partidasElegibles : partidasCompatiblesConLinea(linea.partidasElegibles, linea.unidad.tipoMagnitud);
  const partidas = ordenarParaConsumo(candidatas, datos.jornadaActual);
  const conPureza = !esManual && partidas.some((p) => p.potenciaDeclarada !== null || p.actividadDeclarada != null);
  const sinStock = plan !== null && plan !== "elegir" && !plan.ok;
  const libres = partidas.filter((p) => !lotes.includes(p.id));
  const unidadPesada = unidadDePesada(linea.unidad, linea.unidadStock);
  const precision = precisionDeLinea(unidadPesada, datos.pesada.precisionBalanza);
  const planOk = plan !== null && plan !== "elegir" && plan.ok ? plan : null;
  const partes = planOk ? planOk.partes : [];
  // Physical weight over chosen lots (rounded to balance; exact below 1 division), or ficha's active until covered.
  const aPesar = planOk
    ? sugerenciaPesadaReal(
        esActividad || esEquivalenciaManual ? new Decimal(planOk.totalFisico) : convertirCantidad(new Decimal(planOk.totalFisico), linea.unidadStock, linea.unidad),
        precision,
      ).toFixed()
    : linea.cantidadAPesar;
  const aPesarSimbolo = planOk && (esActividad || esEquivalenciaManual) ? linea.unidadStock.simbolo : linea.unidadSimbolo;
  const mostrarPartes = !esManual && partes.length > 1;
  const vencidas = (ficha?.partidas ?? []).filter((p) => p.vencida);
  const motivoId = `motivoApertura_${linea.id}`;
  // Every row of the línea but its last drops the row border: one visual group.
  const ultimaFilaMotivo = plan !== null && plan !== "elegir" && plan.ok && plan.requiereMotivo;

  return (
    <>
      <tr className={`border-b-0 grid ${exceso ? "grid-cols-3" : "grid-cols-2"} gap-x-3 gap-y-2.5 px-3 pt-3 pb-2 md:table-row md:p-0`}>
        <td className="col-span-full p-0 font-medium text-zinc-900 md:px-3 md:py-2">
          {linea.drogaNombre}
          {esEquivalenciaManual ? (
            <span className="mt-0.5 block">
              <ToneBadge tone="warn">Cantidad manual: sin lote con equivalencia U.I.</ToneBadge>
            </span>
          ) : null}
          {ficha?.prescripcion ? <span className="block text-xs font-normal text-zinc-500">{ficha.prescripcion}</span> : null}
        </td>
        <td className="p-0 text-left font-mono tabular-nums md:whitespace-nowrap md:px-3 md:py-2 md:text-right">
          <span className="mb-0.5 block font-sans text-[11px] font-medium uppercase tracking-wider text-zinc-500 md:hidden">Teórica</span>
          {ficha?.cantidadTeorica ? (
            <CantidadFicha valor={ficha.cantidadTeorica} simbolo={ficha.unidadSimbolo} />
          ) : (
            <Vacio />
          )}
        </td>
        {exceso ? (
          <td className="p-0 text-left font-mono tabular-nums md:whitespace-nowrap md:px-3 md:py-2 md:text-right">
            <span className="mb-0.5 block font-sans text-[11px] font-medium uppercase tracking-wider text-zinc-500 md:hidden">Exceso %</span>
            {ficha?.excesoAplicado}
          </td>
        ) : null}
        <td className="p-0 text-left font-mono font-semibold text-zinc-900 tabular-nums md:px-3 md:py-2 md:text-right">
          <span className="mb-0.5 block font-sans text-[11px] font-medium uppercase tracking-wider text-zinc-500 md:hidden">A pesar</span>
          {linea.cantidadPrescripta ? (
            // Weighed on the balance (other magnitud than the stock): the prescription is a reference, never prefilled.
            <span className="inline-block max-w-[12rem] font-sans text-xs font-normal text-zinc-500">
              Receta pide {formatNumero(linea.cantidadPrescripta.cantidad)} {linea.cantidadPrescripta.simbolo}
            </span>
          ) : linea.esEnraseManual ? (
            <span className="inline-block max-w-[12rem] font-sans font-normal text-zinc-500">Enrase manual</span>
          ) : aPesar ? (
            <span className="whitespace-nowrap">
              <CantidadFicha valor={aPesar} simbolo={aPesarSimbolo} classNameSimbolo="font-normal text-zinc-500" />
            </span>
          ) : (
            <Vacio />
          )}
          {linea.seDosificaEnUi && !linea.esEnraseManual && !linea.sinEquivalencia && (sinStock || esEquivalenciaManual) ? (
            <span className="mt-1 block font-sans text-xs font-normal">
              <button
                type="button"
                className="underline text-zinc-600 hover:text-zinc-900"
                onClick={() => setEquivalenciaManual(linea.id, !esEquivalenciaManual)}
              >
                {esEquivalenciaManual ? "Volver al cálculo automático" : "Usar cantidad manual"}
              </button>
            </span>
          ) : null}
        </td>
        <td className="col-span-full p-0 text-left align-top md:px-3 md:py-2 md:text-right">
          <span className="mb-1 block font-sans text-[11px] font-medium uppercase tracking-wider text-zinc-500 md:hidden">Cantidad real pesada</span>
          <CantidadReal linea={linea} pesada={pesada} />
        </td>
      </tr>

      {partidas.length === 0 ? (
        <tr className={`block md:table-row ${vencidas.length > 0 || sinStock ? "border-b-0" : ""}`}>
          <td colSpan={columnas} className="block px-3 pb-3 pt-0 text-xs text-zinc-500 md:table-cell">
            Sin partidas disponibles para esta droga.
          </td>
        </tr>
      ) : (
        lotes.map((partidaId, k) => {
          const opciones = partidas.filter((p) => p.id === partidaId || !lotes.includes(p.id));
          const parte = partes.find((p) => p.partidaId === partidaId);
          const ultimaFila = k === lotes.length - 1 && !(sinStock || libres.length > 0) && vencidas.length === 0 && !ultimaFilaMotivo;
          return (
            <tr key={partidaId} className={`block px-3 md:table-row md:px-0 ${ultimaFila ? "pb-3 pt-1 md:p-0" : "border-b-0 py-1 md:p-0"}`}>
              <td colSpan={columnas - 2} className={`block p-0 md:table-cell md:pl-6 md:pr-3 ${ultimaFila ? "md:pb-3 md:pt-0.5" : "md:py-0.5"}`}>
                <div className="flex items-center gap-2 text-xs text-zinc-500">
                  {/* Fixed width, right-aligned: "Lote" and "y" leave every select on the same left edge. */}
                  <label htmlFor={`partidas_${linea.id}_${k}`} className="w-7 shrink-0 text-right">
                    {k === 0 ? "Lote" : "y"}
                  </label>
                  <select
                    id={`partidas_${linea.id}_${k}`}
                    value={partidaId}
                    onChange={(event) => setLotes(linea.id, lotes.map((id, i) => (i === k ? event.target.value : id)))}
                    className="input h-8 w-full min-w-0 max-w-full flex-1 truncate py-0 font-mono text-xs md:w-auto md:flex-initial"
                  >
                    {opciones.map((p) => (
                      <option key={p.id} value={p.id}>
                        {etiquetaLote(p, conPureza, datos)}
                      </option>
                    ))}
                  </select>
                  {k > 0 ? (
                    <button type="button" onClick={() => setLotes(linea.id, lotes.filter((_, i) => i !== k))} aria-label="Quitar este lote" className="btn btn-danger-ghost btn-sm btn-icon shrink-0">
                      <Trash2 className="size-3.5" aria-hidden />
                    </button>
                  ) : null}
                </div>
              </td>
              <td
                className={`${mostrarPartes && parte ? "block pt-1" : "hidden"} whitespace-nowrap p-0 text-right font-mono font-medium text-zinc-900 tabular-nums md:table-cell md:px-3 ${
                  ultimaFila ? "md:pb-3 md:pt-0.5" : "md:py-0.5"
                }`}
              >
                {mostrarPartes && parte ? (
                  <>
                    <span className="mr-1.5 font-sans text-xs font-normal text-zinc-500 md:hidden">De este lote:</span>
                    <CantidadDeLote cantidad={sugerenciaPesadaReal(convertirCantidad(new Decimal(parte.cantidad), linea.unidadStock, linea.unidad), precision).toFixed()} simbolo={linea.unidadSimbolo} />
                  </>
                ) : null}
              </td>
              <td className={`hidden md:table-cell ${ultimaFila ? "md:pb-3" : ""}`} />
            </tr>
          );
        })
      )}

      {partidas.length > 0 && (sinStock || libres.length > 0) ? (
        <tr className={`block md:table-row ${vencidas.length > 0 || ultimaFilaMotivo ? "border-b-0" : ""}`}>
          <td colSpan={columnas} className="block px-3 pb-3 pt-1 md:table-cell md:pl-6 md:pr-3 md:pt-0.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              {sinStock ? (
                <span className="flex items-center gap-1 text-red-700 dark:text-red-300">
                  <CircleAlert className="size-3.5 shrink-0" aria-hidden />
                  <span>
                    Stock insuficiente en {lotes.length === 1 ? "el lote elegido" : "los lotes elegidos"}: faltan{" "}
                    <span className="font-mono">
                      {formatNumero(plan.faltante)} {linea.unidadSimbolo}
                    </span>
                    .
                  </span>
                </span>
              ) : lotes.length > 1 ? (
                <span className="text-zinc-500">Se termina primero el lote abierto o el que vence antes, y el resto sale del otro.</span>
              ) : null}
              {libres.length > 0 ? (
                <button type="button" onClick={() => agregarYEnfocar(() => setLotes(linea.id, [...lotes, libres[0]!.id]), () => document.getElementById(`partidas_${linea.id}_${lotes.length}`))} className="btn btn-ghost btn-sm">
                  <Plus className="size-3.5" aria-hidden />
                  Agregar otro lote
                </button>
              ) : null}
            </div>
          </td>
        </tr>
      ) : null}

      {ultimaFilaMotivo ? (
        <tr className={`block md:table-row ${vencidas.length > 0 ? "border-b-0" : ""}`}>
          <td colSpan={columnas} className="block px-3 pb-3 pt-1 md:table-cell md:pl-6 md:pr-3 md:pt-0.5">
            <div className="field max-w-md">
              <label htmlFor={motivoId} className="field-label">
                Motivo de apertura adicional
              </label>
              <input
                id={motivoId}
                value={motivos[linea.id] ?? ""}
                onChange={(event) => setMotivo(linea.id, event.target.value)}
                onBlur={() => guardar(linea.id)}
                aria-invalid={!motivos[linea.id]?.trim() || undefined}
                className="input"
              />
              <p className={motivos[linea.id]?.trim() ? "field-help" : "field-help text-red-600"}>
                Se abre una partida nueva aunque la que ya está abierta alcanza: indicá por qué.
              </p>
            </div>
          </td>
        </tr>
      ) : null}

      {pesada?.bajoLaBalanza || pesada?.sugerirDilucion ? (
        <tr className={vencidas.length > 0 ? "border-b-0" : undefined}>
          <td colSpan={columnas} className="pb-3 pl-6 pr-3 pt-0.5">
            <AvisoBajoLaBalanza
              linea={linea}
              sugerencia={!pesada.bajoLaBalanza}
              elegidas={lotes}
              onUsar={(partidaId) => setLotes(linea.id, [partidaId])}
              puedeElaborar={datos.puedeElaborarLote === true}
              // The dialog's form refreshes the page on success, which lists the new lot for this línea.
              onDilucionCreada={(partidaId) => setLotes(linea.id, [partidaId])}
            />
          </td>
        </tr>
      ) : null}

      {vencidas.length > 0 ? (
        <tr className="block md:table-row">
          <td colSpan={columnas} className="block px-3 pb-3 pt-1 md:table-cell md:pl-6 md:pr-3 md:pt-0.5">
            <LotesVencidos vencidas={vencidas} />
          </td>
        </tr>
      ) : null}
    </>
  );
}

export function TextoSinStock({ disponible, simbolo }: { disponible: string; simbolo: string }) {
  return (
    <span className="block text-red-700 dark:text-red-300">
      Stock insuficiente: hay {formatNumero(disponible)} {simbolo} disponibles.
    </span>
  );
}

function CantidadDeLote({ cantidad, simbolo }: { cantidad: string; simbolo: string }) {
  return <CantidadFicha valor={cantidad} simbolo={simbolo} classNameSimbolo="font-normal text-zinc-500" />;
}

function CantidadReal({ linea, pesada }: { linea: LineaPantalla; pesada: PesadaDeLinea | null }) {
  const { reales, manuales, equivalenciaManuales, setReal, setManual, guardar, guardados, datos } = usePesaje();
  const id = useId();
  const esEquivalenciaManual = Boolean(equivalenciaManuales[linea.id]);
  const esManual = linea.esEnraseManual || esEquivalenciaManual;
  const campo = esManual ? `cantidadManual_${linea.id}` : `cantidadReal_${linea.id}`;
  if (!esManual && !pesada) return <Vacio />;

  const valor = esManual ? (manuales[linea.id] ?? "") : (reales[linea.id] ?? pesada!.sugerida);
  const evaluacion = pesada?.evaluacion ?? null;
  const guardado = guardados[linea.id];
  const unidadPesada = unidadDePesada(linea.unidad, linea.unidadStock);
  const esMasa = !esManual && unidadPesada.tipoMagnitud === "MASA";
  const simboloDisplay = esEquivalenciaManual ? linea.unidadStock.simbolo : esMasa ? "mg" : linea.unidadSimbolo;
  return (
    <div className="flex flex-col items-start gap-1 md:ml-auto md:max-w-[11rem] md:items-end">
      <div className="flex items-center gap-1.5">
        <NumeroInput
          id={id}
          name={campo}
          value={valor}
          onValueChange={(valor) => (esManual ? setManual(linea.id, valor) : setReal(linea.id, valor))}
          onBlur={() => guardar(linea.id)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              guardar(linea.id);
            }
          }}
          aria-label={`Cantidad real pesada de ${linea.drogaNombre} (${simboloDisplay})`}
          title={AYUDA_NUMERO}
          aria-invalid={evaluacion?.fueraDeTolerancia || guardado?.estado === "error" ? true : undefined}
          aria-describedby={`${id}-ayuda`}
          className="input h-8 w-24 py-0 text-right font-mono"
        />
        <span className="w-6 text-xs text-zinc-500">{simboloDisplay}</span>
      </div>
      <p id={`${id}-ayuda`} className="text-left text-xs text-zinc-500 md:text-right" aria-live="polite">
        {esManual ? null : (
          <span className={evaluacion?.fueraDeTolerancia ? "text-amber-700 dark:text-amber-300" : undefined}>
            {evaluacion ? `Desvío ${evaluacion.desvioPorcentaje.greaterThan(0) ? "+" : ""}${formatNumero(evaluacion.desvioPorcentaje.toString())} % (±${formatNumero(datos.pesada.toleranciaPorcentaje)} %)` : null}
          </span>
        )}
        {guardado?.estado === "error" ? <span className="block text-red-700 dark:text-red-300">{guardado.mensaje}</span> : guardado?.estado === "guardando" ? <span className="block">Guardando…</span> : guardado?.estado === "guardado" ? <span className="block">Guardado</span> : null}
      </p>
    </div>
  );
}

/** Confirmation dialog for the ficha's pesadas (`reservarStockAction`). No backdrop close so entered data is not lost. */
