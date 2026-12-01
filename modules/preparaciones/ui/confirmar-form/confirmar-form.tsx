"use client";

/**
 * Reserva / confirmation form (openspec/specs/reserva-stock-preparacion/spec.md, openspec/specs/pesada-real/spec.md).
 * Display-only plan: the server recomputes everything under its locks.
 */
import { useMemo, useState, type ReactNode } from "react";
import { CircleAlert, Info, TriangleAlert } from "lucide-react";
import { ToneBadge } from "@/shared/ui/status-badge";
import { NumeroInput } from "@/shared/ui/numero-input";
import { crearCatalogoUnidades, formatNumero } from "@/shared/format/cantidad";
import { ReauthAwareForm } from "@/modules/auth/ui/reauth-aware-form";
import { CoFirmaDt } from "@/shared/ui/co-firma-dt";
import { confirmarPreparacionAction, recalcularReservaStockAction, reservarStockAction } from "../actions";
import { TipoVencimientoSelect } from "../tipo-vencimiento-select";
import type { DatosConfirmacion } from "@/modules/preparaciones/application/datos-confirmacion";
import { partidasCompatiblesConLinea, requiereElegirPartida } from "@/modules/preparaciones/domain/reparto-linea";
import { unidadDePesada } from "@/modules/preparaciones/domain/pesada-real";
import { AvisoBajoLaBalanza } from "../aviso-bajo-la-balanza";
import { numeroParaInput } from "@/shared/decimal/numero-ingresado";
import {
  cantidadRealDesdeServidor,
  lotesPorDefecto,
  pesadaDeLinea,
  planDeLinea,
} from "../linea-pantalla.utils";
import { PlanLinea } from "./plan-linea";
import { ElegirLotes } from "./elegir-lotes";
import { PesadaReal } from "./pesada-real";

export interface ConfirmarPreparacionFormProps {
  datos: DatosConfirmacion;
  destino: { preparacionId: string } | { fichaTecnicaId: string } | { reservaDePreparacionId: string };
  onSuccess?: (message: string | undefined) => void;
  extraActions?: ReactNode;
  /** Reloads dialog-owned `datos` while preserving typed form values (e.g. after elaborating a dilución). */
  onRecargarDatos?: () => void;
}


export function ConfirmarPreparacionForm({ datos, destino, onSuccess, extraActions, onRecargarDatos }: ConfirmarPreparacionFormProps) {
  const recalcular = "reservaDePreparacionId" in destino;
  const esReserva = !("preparacionId" in destino);

  // Controlled mirrors so typed values survive hide/show.
  const [cantidadesManuales, setCantidadesManuales] = useState<Record<string, string>>(() =>
    Object.fromEntries(datos.lineas.flatMap((l) => (l.reserva?.cantidadManual ? [[l.id, numeroParaInput(l.reserva.cantidadManual)]] : []))),
  );
  const [equivalenciaManuales, setEquivalenciaManuales] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(datos.lineas.map((l) => [l.id, Boolean(l.reserva?.equivalenciaManual ?? l.sinEquivalencia)])),
  );
  const [motivos, setMotivos] = useState<Record<string, string>>(() =>
    Object.fromEntries(datos.lineas.flatMap((l) => (l.reserva?.motivoAperturaAdicional ? [[l.id, l.reserva.motivoAperturaAdicional]] : []))),
  );
  const [elegidas, setElegidas] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(datos.lineas.map((l) => [l.id, lotesPorDefecto(l, datos.jornadaActual)])),
  );
  const [reales, setReales] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      datos.lineas.flatMap((l) =>
        l.reserva?.cantidadReal ? [[l.id, cantidadRealDesdeServidor(l.reserva.cantidadReal, unidadDePesada(l.unidad, l.unidadStock))]] : [],
      ),
    ),
  );

  // Stock amounts are DISPLAYED in a readable unit of the droga's chain (e.g. 999.999,55 mg -> 1.000 g, 2 decimals).
  const catalogo = useMemo(() => crearCatalogoUnidades(datos.unidades), [datos.unidades]);
  const planes = datos.lineas.map((linea) =>
    planDeLinea(linea, cantidadesManuales[linea.id], elegidas[linea.id] ?? [], datos.jornadaActual, Boolean(equivalenciaManuales[linea.id])),
  );
  const pesadas = datos.lineas.map((linea, i) => pesadaDeLinea(linea, planes[i]!, reales[linea.id], datos, Boolean(equivalenciaManuales[linea.id])));
  const requiereCoFirma = pesadas.some((p) => p?.evaluacion?.fueraDeTolerancia);

  const lineasSinStock = planes.filter((plan) => plan !== null && plan !== "elegir" && !plan.ok).length;
  // A reserva writes no libro: a closed jornada only matters when its etiqueta is printed.
  const bloqueada = lineasSinStock > 0 || planes.includes("elegir") || (datos.jornadaCerrada && !esReserva);

  return (
    <div className="flex flex-col gap-5">
      {esReserva ? (
        <div role="note" className="alert alert-info">
          <Info aria-hidden />
          <div>
            <p className="font-semibold">El sistema reserva el stock: primero las partidas abiertas, después las que vencen antes.</p>
            <p>
              Nadie más puede usarlo. El stock se descuenta y el asiento se escribe en el libro recetario recién al imprimir las etiquetas de la receta; hasta entonces podés liberar
              la reserva.
            </p>
          </div>
        </div>
      ) : (
        <div role="note" className="alert alert-warn">
          <TriangleAlert aria-hidden />
          <div>
            <p className="font-semibold">Esta acción es irreversible.</p>
            <p>Al confirmar se descuenta stock de las partidas indicadas y se escribe un asiento en el libro recetario, que no se puede editar ni deshacer.</p>
          </div>
        </div>
      )}

      {datos.jornadaCerrada ? (
        <div role="alert" className="alert alert-danger">
          <CircleAlert aria-hidden />
          <p>
            La jornada de hoy ya fue firmada por el Director Técnico: no se pueden confirmar preparaciones para el día de hoy.
            {esReserva ? " Podés reservar el stock, pero la etiqueta recién se podrá imprimir en la próxima jornada." : null}
          </p>
        </div>
      ) : null}

      {lineasSinStock > 0 ? (
        <div role="alert" className="alert alert-danger">
          <CircleAlert aria-hidden />
          <p>
            {lineasSinStock === 1 ? "Una línea no tiene" : `${lineasSinStock} líneas no tienen`} stock suficiente: no se puede {esReserva ? "reservar" : "confirmar"} hasta que haya saldo.
            {esReserva ? null : " Podés descartar la preparación más abajo."}
          </p>
        </div>
      ) : null}

      <ReauthAwareForm
        action={recalcular ? recalcularReservaStockAction : esReserva ? reservarStockAction : confirmarPreparacionAction}
        accion="preparaciones.confirmar"
        submitLabel={recalcular ? "Recalcular reserva" : esReserva ? "Marcar como preparada" : "Confirmar preparación"}
        pendingLabel={esReserva ? "Reservando…" : "Confirmando…"}
        submitDisabled={bloqueada}
        className="flex flex-col gap-4"
        extraActions={extraActions}
        onSuccess={onSuccess ? (state) => onSuccess(state.message) : undefined}
      >
        {"fichaTecnicaId" in destino ? (
          <input type="hidden" name="fichaTecnicaId" value={destino.fichaTecnicaId} />
        ) : (
          <input type="hidden" name="preparacionId" value={"reservaDePreparacionId" in destino ? destino.reservaDePreparacionId : destino.preparacionId} />
        )}

        {datos.lineas.map((linea, indice) => {
          const plan = planes[indice]!;
          const esEquivalenciaManual = Boolean(equivalenciaManuales[linea.id]);
          const esManual = linea.esEnraseManual || esEquivalenciaManual;
          const simboloManual = esEquivalenciaManual ? linea.unidadStock.simbolo : linea.unidadSimbolo;
          const permiteToggleManual = Boolean(linea.seDosificaEnUi && !linea.esEnraseManual && !linea.sinEquivalencia);
          return (
            <fieldset key={linea.id} className="group-card" data-alerta={(plan !== null && plan !== "elegir" && !plan.ok) || esEquivalenciaManual || undefined}>
              <input type="hidden" name="lineaIds" value={linea.id} />
              {linea.seDosificaEnUi && !linea.esEnraseManual ? (
                <input type="hidden" name={`equivalenciaManual_${linea.id}`} value={esEquivalenciaManual ? "true" : "false"} />
              ) : null}
              <legend className="sr-only">
                Línea {linea.orden + 1}: {linea.drogaNombre}
              </legend>
              <div className="group-card-header">
                <span className="index-badge" aria-hidden>
                  {linea.orden + 1}
                </span>
                <p className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-900">{linea.drogaNombre}</p>
                {esEquivalenciaManual ? <ToneBadge tone="warn">Cantidad manual (sin equivalencia U.I.)</ToneBadge> : null}
                {linea.cantidadPrescripta ? (
                  <p className="text-right text-xs text-zinc-500">
                    Receta pide {formatNumero(linea.cantidadPrescripta.cantidad)} {linea.cantidadPrescripta.simbolo}
                  </p>
                ) : linea.esEnraseManual ? (
                  <ToneBadge tone="neutral">Enrase manual</ToneBadge>
                ) : (
                  <p className="text-right text-xs text-zinc-500">
                    A pesar{" "}
                    <span className="font-mono text-sm font-semibold text-zinc-900 tabular-nums">
                      {linea.cantidadAPesar} {linea.unidadSimbolo}
                    </span>
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-4 p-4">
                {esEquivalenciaManual ? (
                  <div role="note" className="alert alert-warn">
                    <TriangleAlert aria-hidden />
                    <div className="flex flex-1 flex-wrap items-center justify-between gap-2">
                      <p>
                        {linea.sinEquivalencia
                          ? "Cantidad manual: sin lote con equivalencia U.I. compatible. Ingresá la cantidad física a pesar para revisión."
                          : "Cantidad manual: sin equivalencia U.I. automática. Revisá la cantidad física a pesar."}
                      </p>
                      {permiteToggleManual ? (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setEquivalenciaManuales((prev) => ({ ...prev, [linea.id]: false }));
                            setElegidas((prev) => ({ ...prev, [linea.id]: lotesPorDefecto({ ...linea, reserva: null }, datos.jornadaActual) }));
                          }}
                        >
                          Volver al cálculo automático
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {esManual ? (
                  <div className="field max-w-xs">
                    <label htmlFor={`cantidadManual_${linea.id}`} className="field-label">
                      Cantidad real registrada ({simboloManual})
                    </label>
                    <NumeroInput
                      id={`cantidadManual_${linea.id}`}
                      name={`cantidadManual_${linea.id}`}
                      required
                      defaultValue={linea.reserva?.cantidadManual ? numeroParaInput(linea.reserva.cantidadManual) : undefined}
                      onValueChange={(valor) => {
                        setCantidadesManuales((prev) => ({ ...prev, [linea.id]: valor }));
                      }}
                      className="input font-mono"
                    />
                  </div>
                ) : null}

                {linea.partidasElegibles.length > 0 ? (
                  <ElegirLotes
                    linea={linea}
                    esManual={esManual}
                    elegidas={elegidas[linea.id] ?? []}
                    onChange={(ids) => setElegidas((prev) => ({ ...prev, [linea.id]: ids }))}
                    catalogo={catalogo}
                    datos={datos}
                  />
                ) : null}

                <PlanLinea
                  linea={linea}
                  plan={plan}
                  esManual={esManual}
                  esEquivalenciaManual={esEquivalenciaManual}
                  onUsarManual={
                    permiteToggleManual && !esEquivalenciaManual
                      ? () => setEquivalenciaManuales((prev) => ({ ...prev, [linea.id]: true }))
                      : undefined
                  }
                  catalogo={catalogo}
                  datos={datos}
                />

                {pesadas[indice] ? (
                  <PesadaReal
                    linea={linea}
                    pesada={pesadas[indice]!}
                    valor={reales[linea.id] ?? pesadas[indice]!.sugerida}
                    tolerancia={datos.pesada.toleranciaPorcentaje}
                    onChange={(valor) => setReales((prev) => ({ ...prev, [linea.id]: valor }))}
                  />
                ) : null}

                {pesadas[indice]?.bajoLaBalanza || pesadas[indice]?.sugerirDilucion ? (
                  <AvisoBajoLaBalanza
                    linea={linea}
                    sugerencia={!pesadas[indice]!.bajoLaBalanza}
                    elegidas={elegidas[linea.id] ?? []}
                    onUsar={(partidaId) => setElegidas((prev) => ({ ...prev, [linea.id]: [partidaId] }))}
                    puedeElaborar={datos.puedeElaborarLote === true}
                    onDilucionCreada={(partidaId) => {
                      setElegidas((prev) => ({ ...prev, [linea.id]: [partidaId] }));
                      onRecargarDatos?.();
                    }}
                  />
                ) : null}

                {plan !== null && plan !== "elegir" && plan.ok && plan.requiereMotivo ? (
                  <div className="field">
                    <label htmlFor={`motivoApertura_${linea.id}`} className="field-label">
                      Motivo de apertura adicional
                    </label>
                    <input
                      id={`motivoApertura_${linea.id}`}
                      name={`motivoApertura_${linea.id}`}
                      type="text"
                      required
                      defaultValue={motivos[linea.id]}
                      onChange={(event) => {
                        const valor = event.target.value;
                        setMotivos((prev) => ({ ...prev, [linea.id]: valor }));
                      }}
                      aria-describedby={`motivoApertura_${linea.id}_ayuda`}
                      aria-invalid={!motivos[linea.id]?.trim() || undefined}
                      className="input"
                    />
                    <p id={`motivoApertura_${linea.id}_ayuda`} className={motivos[linea.id]?.trim() ? "field-help" : "field-help text-red-600"}>
                      Se abre una partida nueva aunque la que ya está abierta alcanza: indicá por qué.
                    </p>
                  </div>
                ) : null}
              </div>
            </fieldset>
          );
        })}

        {requiereCoFirma ? <CoFirmaDt dts={datos.dts} titulo="Co-firma del Director Técnico (pesada fuera de tolerancia)" /> : null}

        {/* openspec/specs/vencimiento-preparado/spec.md R10: dated only when confirming, never on a reserva. */}
        {esReserva ? null : (
          <TipoVencimientoSelect id="tipoVencimiento" name="tipoVencimiento" label="Vencimiento del preparado" mesesEstandar={datos.mesesVencimientoPreparado} />
        )}
      </ReauthAwareForm>
    </div>
  );
}
