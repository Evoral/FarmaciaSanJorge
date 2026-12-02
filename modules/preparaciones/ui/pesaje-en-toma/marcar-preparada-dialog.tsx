"use client";

import { useId, useMemo, useRef, useState } from "react";
import { CircleAlert, FlaskConical, Info, TriangleAlert, X } from "lucide-react";
import { formatNumero } from "@/shared/format/cantidad";
import { ToneBadge } from "@/shared/ui/status-badge";
import { CoFirmaDt } from "@/shared/ui/co-firma-dt";
import { toast } from "@/shared/ui/toast";
import { ReauthAwareForm } from "@/modules/auth/ui/reauth-aware-form";
import { unidadDePesada } from "../../domain/pesada-real";
import { avisoExcipienteUi, textoDesglosePorUnidad } from "../../domain/excipiente-por-unidad";
import { cantidadRealParaServidor, cantidadValida } from "../linea-pantalla.utils";
import { reservarStockAction } from "../actions";
import { usePesaje, type FilaInsumo } from "./pesaje-contexto";
import { CamposInsumo } from "./borradores";
import { BuscadorExcipiente, CantidadExcipiente } from "./excipiente";
import { AgregarInsumo, BuscadorInsumo, CantidadInsumo } from "./insumos";
import { excipienteAPesar, faltanteDeStock, lineasConPesoFisico } from "./pesaje.utils";

export function MarcarPreparadaDialog({ itemNombre }: { itemNombre: string }) {
  const { datos, elegidas, reales, manuales, equivalenciaManuales, motivos, planes, pesadas, excipiente, insumos, setMotivo, guardar } = usePesaje();
  const excipienteElegido = excipiente?.opciones.find((o) => o.id === excipiente.drogaId) ?? null;
  const lineasConPeso = lineasConPesoFisico(datos.lineas, planes);
  const aPesarExcipiente = excipiente ? excipienteAPesar(excipiente, lineasConPeso) : null;
  const avisoUiExcipiente = avisoExcipienteUi(lineasConPeso);
  const faltaExcipiente = excipienteElegido !== null && cantidadValida(excipiente?.cantidad) === null;
  const filasInsumo = insumos?.filas ?? [];
  const insumoSinCantidad = (f: FilaInsumo) => f.drogaId !== null && cantidadValida(f.cantidad) === null;
  const insumoSinStock = (f: FilaInsumo) => {
    const opcion = insumos?.opciones.find((o) => o.id === f.drogaId);
    return opcion !== undefined && faltanteDeStock(opcion.disponible, cantidadValida(f.cantidad)) !== null;
  };
  const dialogRef = useRef<HTMLDialogElement>(null);
  const tituloId = useId();

  const lineasSinStock = planes.filter((plan) => plan !== null && plan !== "elegir" && !plan.ok).length;
  const faltaManual = datos.lineas.some((l) => (l.esEnraseManual || Boolean(equivalenciaManuales[l.id])) && !manuales[l.id]?.trim());
  const sinLote = datos.lineas.some((l, i) => planes[i] === "elegir" || (l.partidasElegibles.length === 0 && !l.esEnraseManual && !equivalenciaManuales[l.id]));
  const requiereCoFirma = pesadas.some((p) => p?.evaluacion?.fueraDeTolerancia);
  const lineasConMotivo = datos.lineas.filter((_, i) => {
    const plan = planes[i];
    return plan !== null && plan !== undefined && plan !== "elegir" && plan.ok && plan.requiereMotivo;
  });
  const faltaMotivo = lineasConMotivo.some((l) => !motivos[l.id]?.trim());
  const excipienteSinStock = excipienteElegido !== null && aPesarExcipiente !== null && faltanteDeStock(excipienteElegido.disponible, aPesarExcipiente.total) !== null;
  const sinStockInsumo = excipienteSinStock || filasInsumo.some(insumoSinStock);
  const bloqueada = lineasSinStock > 0 || faltaManual || sinLote || faltaExcipiente || filasInsumo.some(insumoSinCantidad) || faltaMotivo || sinStockInsumo;
  const loteDe = useMemo(() => new Map(datos.lineas.flatMap((l) => l.partidasElegibles.map((p) => [p.id, p.lote] as const))), [datos.lineas]);
  const [agregarExcipiente, setAgregarExcipiente] = useState(false);
  const [insumosFijos, setInsumosFijos] = useState<ReadonlySet<string>>(() => new Set());
  const faltaMaterialFijo = filasInsumo.some((f) => f.tipo === "MATERIAL" && insumosFijos.has(f.clave) && insumoSinCantidad(f));
  const faltaInsumoFijo = filasInsumo.some((f) => f.tipo === "ADICIONAL" && insumosFijos.has(f.clave) && insumoSinCantidad(f));
  // Bumped on open: native <dialog> stays mounted when closed, so previous useActionState errors would otherwise persist.
  const [apertura, setApertura] = useState(0);

  function abrir() {
    setApertura((n) => n + 1);
    setAgregarExcipiente(excipiente !== null && excipienteElegido === null && excipiente.opciones.length > 0);
    setInsumosFijos(new Set(filasInsumo.filter((f) => f.drogaId).map((f) => f.clave)));
    dialogRef.current?.showModal();
  }

  function cerrar() {
    dialogRef.current?.close();
  }

  return (
    <>
      <button type="button" onClick={abrir} aria-haspopup="dialog" className="btn btn-primary">
        <FlaskConical className="size-4" aria-hidden />
        Marcar como preparada
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={tituloId}
        className="card m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto p-0 text-left text-foreground shadow-lg backdrop:bg-black/40 dark:border-zinc-800 dark:bg-zinc-900"
      >
        <div className="flex flex-col gap-4 p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id={tituloId} className="text-lg font-semibold">
                Marcar como preparada
              </h2>
              <p className="truncate text-sm text-zinc-500">{itemNombre}</p>
            </div>
            <button type="button" onClick={cerrar} aria-label="Cerrar" className="btn btn-ghost btn-sm">
              <X className="size-4" aria-hidden />
            </button>
          </div>

          <div role="note" className="alert alert-info">
            <Info aria-hidden />
            <p>Se reserva el stock de estos lotes. Se descuenta y se escribe en el libro recetario recién al imprimir las etiquetas de la receta.</p>
          </div>
          {datos.jornadaCerrada ? (
            <div role="alert" className="alert alert-danger">
              <CircleAlert aria-hidden />
              <p>La jornada de hoy ya fue firmada por el Director Técnico: podés reservar el stock, pero la etiqueta recién se podrá imprimir en la próxima jornada.</p>
            </div>
          ) : null}
          {lineasSinStock > 0 || faltaManual || sinLote || (faltaExcipiente && !agregarExcipiente) || faltaMaterialFijo || faltaInsumoFijo || sinStockInsumo ? (
            <div role="alert" className="alert alert-danger">
              <CircleAlert aria-hidden />
              <p>
                {lineasSinStock > 0 ? "Hay líneas sin stock suficiente en los lotes elegidos. " : null}
                {sinLote ? "Hay líneas sin lote. " : null}
                {faltaManual ? "Falta la cantidad real pesada de una línea. " : null}
                {faltaExcipiente && !agregarExcipiente ? "Falta la cantidad del excipiente. " : null}
                {faltaMaterialFijo ? "Falta la cantidad del material. " : null}
                {faltaInsumoFijo ? "Falta la cantidad de un insumo. " : null}
                {sinStockInsumo ? "No alcanza el stock del material, de un insumo o del excipiente. " : null}
                Completalo en la ficha técnica.
              </p>
            </div>
          ) : null}

          <ul className="flex flex-col divide-y divide-zinc-100 text-sm">
            {datos.lineas.map((linea, i) => {
              const pesada = pesadas[i];
              const esEquivalenciaManual = Boolean(equivalenciaManuales[linea.id]);
              const esManual = linea.esEnraseManual || esEquivalenciaManual;
              const real = esManual ? manuales[linea.id] : (reales[linea.id] ?? pesada?.sugerida);
              const unidadPesada = unidadDePesada(linea.unidad, linea.unidadStock);
              const esMasa = !esManual && unidadPesada.tipoMagnitud === "MASA";
              const simboloDisplay = esEquivalenciaManual ? linea.unidadStock.simbolo : esMasa ? "mg" : linea.unidadSimbolo;
              return (
                <li key={linea.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
                  <span className="min-w-0">
                    <span className="font-medium text-zinc-900">{linea.drogaNombre}</span>{" "}
                    <span className="text-xs text-zinc-500">
                      Lote{(elegidas[linea.id]?.length ?? 0) > 1 ? "s" : ""} <span className="font-mono">{(elegidas[linea.id] ?? []).map((id) => loteDe.get(id) ?? "—").join(" → ") || "—"}</span>
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    {esEquivalenciaManual ? <ToneBadge tone="warn">Cantidad manual (sin equivalencia U.I.)</ToneBadge> : null}
                    {pesada?.evaluacion?.fueraDeTolerancia ? <ToneBadge tone="warn">Fuera de tolerancia</ToneBadge> : null}
                    <span className="font-mono font-semibold tabular-nums text-zinc-900">
                      {real?.trim() ? `${cantidadValida(real) ? formatNumero(cantidadValida(real)!) : real} ${simboloDisplay}` : "—"}
                    </span>
                  </span>
                </li>
              );
            })}
            {agregarExcipiente ? (
              <li className="flex flex-col gap-2 py-2">
                <span className="text-xs text-zinc-500">No agregaste el excipiente en la ficha. Si usaste uno, buscalo acá con su cantidad.</span>
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  <div className="min-w-[12rem] flex-1">
                    <BuscadorExcipiente flotante />
                  </div>
                  <CantidadExcipiente />
                </div>
              </li>
            ) : excipienteElegido ? (
              <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
                <span className="min-w-0">
                  <span className="text-xs text-zinc-500">Excipiente</span> <span className="font-medium text-zinc-900">{excipienteElegido.nombre}</span>{" "}
                  <span className="text-xs text-zinc-500">(lote más viejo, automático)</span>
                </span>
                <span className="font-mono font-semibold tabular-nums text-zinc-900">
                  {aPesarExcipiente && aPesarExcipiente.total.greaterThan(0) ? `${formatNumero(aPesarExcipiente.total.toString())} ${excipienteElegido.unidadSimbolo}` : "—"}
                </span>
                {excipiente?.porUnidad && excipiente.unidades && aPesarExcipiente?.porUnidad && aPesarExcipiente.total.greaterThan(0) ? (
                  <span className="basis-full text-right text-xs text-zinc-500">
                    {textoDesglosePorUnidad(aPesarExcipiente.porUnidad, excipienteElegido.unidadSimbolo, excipiente.unidades.cantidad, excipiente.unidades.plural)}
                  </span>
                ) : null}
                {avisoUiExcipiente && aPesarExcipiente?.drogas === null ? (
                  <span className="basis-full text-xs text-amber-700 dark:text-amber-300">{avisoUiExcipiente}</span>
                ) : null}
              </li>
            ) : null}
            {filasInsumo.map((fila) =>
              insumosFijos.has(fila.clave) ? <InsumoFijo key={fila.clave} fila={fila} /> : <InsumoEnDialogo key={fila.clave} fila={fila} />,
            )}
            {insumos && insumos.opciones.length > 0 ? (
              <li className="py-2">
                <AgregarInsumo />
              </li>
            ) : null}
          </ul>

          {requiereCoFirma ? (
            <div role="note" className="alert alert-warn">
              <TriangleAlert aria-hidden />
              <p>Hay pesadas fuera de la tolerancia: volvé a pesar o pedí la co-firma del Director Técnico.</p>
            </div>
          ) : null}

          <ReauthAwareForm
            key={apertura}
            action={reservarStockAction}
            accion="preparaciones.confirmar"
            submitLabel="Marcar como preparada"
            pendingLabel="Reservando…"
            submitDisabled={bloqueada}
            className="flex flex-col gap-4"
            extraActions={
              <button type="button" onClick={cerrar} className="btn btn-secondary">
                Cancelar
              </button>
            }
            onSuccess={(state) => {
              if (state.message) toast(state.message);
              cerrar();
            }}
          >
            <input type="hidden" name="fichaTecnicaId" value={datos.fichaTecnicaId} />
            {datos.lineas.map((linea, i) => {
              const esEquivalenciaManual = Boolean(equivalenciaManuales[linea.id]);
              const esManual = linea.esEnraseManual || esEquivalenciaManual;
              const unidadPesada = unidadDePesada(linea.unidad, linea.unidadStock);
              return (
                <div key={linea.id} hidden>
                  <input type="hidden" name="lineaIds" value={linea.id} />
                  {linea.seDosificaEnUi && !linea.esEnraseManual ? (
                    <input type="hidden" name={`equivalenciaManual_${linea.id}`} value={esEquivalenciaManual ? "true" : "false"} />
                  ) : null}
                  {(elegidas[linea.id] ?? []).map((id) => (
                    <input key={id} type="hidden" name={`partidas_${linea.id}`} value={id} />
                  ))}
                  {esManual ? (
                    <input type="hidden" name={`cantidadManual_${linea.id}`} value={manuales[linea.id] ?? ""} />
                  ) : pesadas[i] ? (
                    <input type="hidden" name={`cantidadReal_${linea.id}`} value={cantidadRealParaServidor(reales[linea.id] ?? pesadas[i]!.sugerida, unidadPesada)} />
                  ) : null}
                </div>
              );
            })}
            {excipienteElegido ? (
              <div hidden>
                <input type="hidden" name="excipienteDrogaId" value={excipienteElegido.id} />
                <input type="hidden" name="excipienteCantidad" value={excipiente?.cantidad ?? ""} />
                {excipiente?.porUnidad ? <input type="hidden" name="excipientePorUnidad" value="on" /> : null}
              </div>
            ) : null}
            {filasInsumo
              .filter((f) => f.drogaId)
              .map((f) => (
                <div key={f.clave} hidden>
                  <CamposInsumo fila={f} />
                </div>
              ))}
            {lineasConMotivo.map((linea) => {
              // Its own id: the ficha's field (still in the page behind the dialog) owns `motivoApertura_<id>`.
              const id = `motivoAperturaDialogo_${linea.id}`;
              const pendiente = !motivos[linea.id]?.trim();
              return (
                <div key={linea.id} className="field">
                  <label htmlFor={id} className="field-label">
                    Motivo de apertura adicional <span className="font-normal text-zinc-500">· {linea.drogaNombre}</span>
                  </label>
                  <input
                    id={id}
                    name={`motivoApertura_${linea.id}`}
                    value={motivos[linea.id] ?? ""}
                    onChange={(event) => setMotivo(linea.id, event.target.value)}
                    onBlur={() => guardar(linea.id)}
                    required
                    aria-invalid={pendiente || undefined}
                    aria-describedby={`${id}_ayuda`}
                    className="input"
                  />
                  <p id={`${id}_ayuda`} className={pendiente ? "field-help text-red-600" : "field-help"}>
                    Se abre una partida nueva aunque la que ya está abierta alcanza: indicá por qué.
                  </p>
                </div>
              );
            })}
            {requiereCoFirma ? <CoFirmaDt dts={datos.dts} titulo="Co-firma del Director Técnico (pesada fuera de tolerancia)" /> : null}
          </ReauthAwareForm>
        </div>
      </dialog>
    </>
  );
}

function InsumoFijo({ fila }: { fila: FilaInsumo }) {
  const { insumos } = usePesaje();
  const elegido = insumos?.opciones.find((o) => o.id === fila.drogaId) ?? null;
  if (!elegido) return null;
  const cantidad = cantidadValida(fila.cantidad);
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
      <span className="min-w-0">
        <span className="text-xs text-zinc-500">{fila.tipo === "MATERIAL" ? "Material" : "Insumo"}</span> <span className="font-medium text-zinc-900">{elegido.nombre}</span>{" "}
        <span className="text-xs text-zinc-500">(lote más viejo, automático)</span>
      </span>
      <span className="font-mono font-semibold tabular-nums text-zinc-900">{cantidad ? `${formatNumero(cantidad.toString())} ${elegido.unidadSimbolo}` : "—"}</span>
    </li>
  );
}

function InsumoEnDialogo({ fila }: { fila: FilaInsumo }) {
  const { insumos } = usePesaje();
  if (!insumos) return null;
  const esMaterial = fila.tipo === "MATERIAL";
  if (esMaterial && !insumos.opciones.some((o) => o.clase === "MATERIAL")) return null;
  return (
    <li className="flex flex-col gap-2 py-2">
      {esMaterial ? (
        <span className="text-xs text-zinc-500">
          {insumos.capsulas
            ? "No elegiste el tipo de cápsula en la ficha. Elegilo acá para descontarlo del stock."
            : "No agregaste el material en la ficha. Si usaste uno, buscalo acá con su cantidad."}
        </span>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <BuscadorInsumo fila={fila} flotante />
        </div>
        <CantidadInsumo fila={fila} />
      </div>
    </li>
  );
}
