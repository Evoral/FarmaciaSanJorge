"use client";

import {
  useState,
  useRef,
  useTransition,
  useMemo,
} from "react";
import {
  Plus,
  ArrowRight,
  AlertTriangle,
  X,
  Loader2,
  FileSpreadsheet,
  Download,
} from "lucide-react";
import { filtrarOpciones } from "@/shared/ui/combobox";
import { ToneBadge } from "@/shared/ui/status-badge";
import { toast } from "@/shared/ui/toast";
import { agregarYEnfocar, filaDeLista } from "@/shared/ui/enfocar-al-agregar";
import { markInvalidFields } from "@/shared/ui/field-errors";
import { useOperador } from "@/shared/ui/operador";
import { CAMPO_OPERADOR_PIN } from "@/shared/auth/operador-campos";
import { formatVencimientoLote } from "@/shared/format/fecha";
import { dec } from "@/shared/decimal";
import {
  guardarFilaRelevamientoAction,
  quitarFilaRelevamientoAction,
  pasarAStockAction,
  type PasarAStockState,
} from "../actions";
import { claveGrupo } from "../../domain/existencia-inicial";
import type { ImportarPlanillaExcelResultado } from "../../application/importar-planilla-excel";
import type {
  FilaPlanillaConEstado,
  PartidaExistenciaInicialView,
  DrogaFaltanCargarRaw,
} from "../../application/get-planilla-relevamiento";
import {
  GRID_COLS_CLASS,
  type OpcionConMagnitud,
  type OpcionSimple,
} from "./planilla.utils";
import { ImportarExcelDialogForm } from "./importar-excel-dialog";
import { FilaPlanillaItem } from "./fila-planilla";
import { DialogCorregirPartidaContent } from "./corregir-partida-dialog";

export interface PlanillaExistenciaInicialProps {
  filas: FilaPlanillaConEstado[];
  partidas: PartidaExistenciaInicialView[];
  faltanCargar: DrogaFaltanCargarRaw[];
  drogas: OpcionConMagnitud[];
  proveedores: OpcionSimple[];
  unidades: OpcionConMagnitud[];
  puedeEditar: boolean;
  puedePasarAStock: boolean;
  puedeCorregirPartida?: boolean;
  puedeCorregirCosto?: boolean;
  dts?: readonly { id: string; label: string }[];
  operadorEsDt?: boolean;
  jornadaActual: string;
  abierto: boolean;
}

const DIALOG_CLASS =
  "card m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-2xl p-0 text-left text-foreground shadow-lg backdrop:bg-black/40 dark:border-zinc-800 dark:bg-zinc-900";

export function PlanillaExistenciaInicial({
  filas: initialFilas,
  partidas,
  faltanCargar,
  drogas,
  proveedores,
  unidades,
  puedeEditar,
  puedePasarAStock,
  puedeCorregirPartida = false,
  puedeCorregirCosto = false,
  dts = [],
  operadorEsDt = false,
  jornadaActual,
  abierto,
}: PlanillaExistenciaInicialProps) {
  const [prevInitialFilas, setPrevInitialFilas] = useState(initialFilas);
  const [filas, setFilas] = useState<FilaPlanillaConEstado[]>(initialFilas);
  const filasRef = useRef<FilaPlanillaConEstado[]>(initialFilas);
  filasRef.current = filas;

  const [partidaACorregir, setPartidaACorregir] = useState<PartidaExistenciaInicialView | null>(null);
  const dialogCorreccionRef = useRef<HTMLDialogElement>(null);

  function abrirCorreccion(p: PartidaExistenciaInicialView) {
    setPartidaACorregir(p);
    dialogCorreccionRef.current?.showModal();
  }

  function cerrarCorreccion() {
    dialogCorreccionRef.current?.close();
    setPartidaACorregir(null);
  }

  const locallyCreatedUnsavedRef = useRef<Set<string>>(new Set());

  const dirtyRowIdsRef = useRef<Set<string>>(new Set());
  const editVersionRef = useRef<Map<string, number>>(new Map());

  const saveQueuesRef = useRef<Map<string, Promise<unknown>>>(new Map());

  const [rowErrors, setRowErrors] = useState<Map<string, string>>(new Map());

  const dialogRef = useRef<HTMLDialogElement>(null);
  const [apertura, setApertura] = useState(0);
  const [resultadoPasar, setResultadoPasar] = useState<PasarAStockState | null>(null);
  const [isPendingPasar, startTransitionPasar] = useTransition();
  const operador = useOperador();

  const importDialogRef = useRef<HTMLDialogElement>(null);
  const [aperturaImport, setAperturaImport] = useState(0);
  const [ultimoResultadoImport, setUltimoResultadoImport] = useState<ImportarPlanillaExcelResultado | null>(null);

  if (initialFilas !== prevInitialFilas) {
    setPrevInitialFilas(initialFilas);
    const localMap = new Map(filas.map((f) => [f.id, f]));
    const serverMap = new Map(initialFilas.map((s) => [s.id, s]));

    const merged: FilaPlanillaConEstado[] = initialFilas.map((serverRow) => {
      const localRow = localMap.get(serverRow.id);
      if (localRow && dirtyRowIdsRef.current.has(serverRow.id)) {
        return {
          ...serverRow,
          drogaId: localRow.drogaId,
          lote: localRow.lote,
          fechaVencimiento: localRow.fechaVencimiento,
          cantidad: localRow.cantidad,
          unidadMedidaId: localRow.unidadMedidaId,
          potenciaDeclarada: localRow.potenciaDeclarada,
          actividadDeclarada: localRow.actividadDeclarada,
          costoUnitario: localRow.costoUnitario,
          proveedorId: localRow.proveedorId,
          textoDroga: localRow.textoDroga,
          drogaNombre:
            localRow.drogaId === serverRow.drogaId
              ? serverRow.drogaNombre
              : (localRow.drogaNombre ?? serverRow.drogaNombre),
          drogaClase:
            localRow.drogaId === serverRow.drogaId
              ? serverRow.drogaClase
              : (localRow.drogaClase ?? serverRow.drogaClase),
          proveedorRazonSocial:
            localRow.proveedorId === serverRow.proveedorId
              ? serverRow.proveedorRazonSocial
              : (localRow.proveedorRazonSocial ?? serverRow.proveedorRazonSocial),
          unidadSimbolo:
            localRow.unidadMedidaId === serverRow.unidadMedidaId
              ? serverRow.unidadSimbolo
              : (localRow.unidadSimbolo ?? serverRow.unidadSimbolo),
        };
      }
      return serverRow;
    });

    for (const localRow of filas) {
      if (!serverMap.has(localRow.id) && locallyCreatedUnsavedRef.current.has(localRow.id)) {
        merged.push(localRow);
      }
    }

    setFilas(merged);
    filasRef.current = merged;
  }

  const buscarDrogas = useMemo(
    () =>
      filtrarOpciones(
        drogas.map((d) => ({
          value: d.id,
          label: d.label,
          sinonimos: d.sinonimos,
        })),
      ),
    [drogas],
  );

  const buscarProveedores = useMemo(
    () =>
      filtrarOpciones(
        proveedores.map((p) => ({
          value: p.id,
          label: p.label,
        })),
      ),
    [proveedores],
  );

  function handleAgregarFila() {
    if (!puedeEditar || !abierto) return;
    const newId = crypto.randomUUID();
    locallyCreatedUnsavedRef.current.add(newId);
    dirtyRowIdsRef.current.add(newId);
    editVersionRef.current.set(newId, 1);

    const nuevaFila: FilaPlanillaConEstado = {
      id: newId,
      drogaId: null,
      drogaNombre: null,
      drogaClase: null,
      drogaSeDosificaEnUi: false,
      lote: null,
      fechaVencimiento: null,
      cantidad: null,
      cantidadBase: null,
      unidadMedidaId: null,
      unidadSimbolo: null,
      unidadBaseSimbolo: null,
      potenciaDeclarada: null,
      actividadDeclarada: null,
      costoUnitario: null,
      proveedorId: null,
      proveedorRazonSocial: null,
      textoDroga: null,
      creadoPorNombre: "",
      creadoPorApellido: "",
      creadoEn: new Date(),
      actualizadoEn: new Date(),
      estado: {
        tipo: "incompleta",
        campoFaltante: "droga",
        motivo: "Falta la droga",
      },
    };
    setFilas((prev) => {
      const next = [...prev, nuevaFila];
      filasRef.current = next;
      return next;
    });
  }

  async function handleQuitarFila(id: string) {
    if (!puedeEditar || !abierto) return;

    const index = filasRef.current.findIndex((f) => f.id === id);
    if (index === -1) return;
    const filaAEliminar = filasRef.current[index]!;

    const wasLocallyCreatedUnsaved = locallyCreatedUnsavedRef.current.has(id);
    locallyCreatedUnsavedRef.current.delete(id);
    dirtyRowIdsRef.current.delete(id);

    setFilas((prev) => {
      const next = prev.filter((f) => f.id !== id);
      filasRef.current = next;
      return next;
    });

    try {
      const res = await quitarFilaRelevamientoAction({ id });
      if (res.status === "error") {
        if (wasLocallyCreatedUnsaved) {
          locallyCreatedUnsavedRef.current.add(id);
        }
        setFilas((prev) => {
          const next = [...prev];
          const insertAt = Math.min(index, next.length);
          next.splice(insertAt, 0, filaAEliminar);
          filasRef.current = next;
          return next;
        });
        setRowErrors((prev) => new Map(prev).set(id, res.message));
        toast(res.message, "error");
      }
    } catch (err) {
      if (wasLocallyCreatedUnsaved) {
        locallyCreatedUnsavedRef.current.add(id);
      }
      setFilas((prev) => {
        const next = [...prev];
        const insertAt = Math.min(index, next.length);
        next.splice(insertAt, 0, filaAEliminar);
        filasRef.current = next;
        return next;
      });
      const msg = err instanceof Error ? err.message : "No se pudo quitar la fila.";
      setRowErrors((prev) => new Map(prev).set(id, msg));
      toast(msg, "error");
    }
  }

  function updateFila(id: string, patch: Partial<FilaPlanillaConEstado>) {
    dirtyRowIdsRef.current.add(id);
    const nextVer = (editVersionRef.current.get(id) ?? 0) + 1;
    editVersionRef.current.set(id, nextVer);

    setRowErrors((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Map(prev);
      next.delete(id);
      return next;
    });

    setFilas((prev) => {
      const next = prev.map((f) => (f.id === id ? { ...f, ...patch } : f));
      filasRef.current = next;
      return next;
    });
  }

  function guardarFila(id: string, formEl: HTMLFormElement | null) {
    if (!puedeEditar || !abierto) return;

    const prevPromise = saveQueuesRef.current.get(id) ?? Promise.resolve();
    const nextPromise = prevPromise
      .catch(() => {})
      .then(async () => {
        const fila = filasRef.current.find((f) => f.id === id);
        if (!fila) return;

        const versionAtStart = editVersionRef.current.get(id) ?? 0;

        const res = await guardarFilaRelevamientoAction({
          id: fila.id,
          drogaId: fila.drogaId || null,
          lote: fila.lote ? fila.lote.trim() : null,
          fechaVencimiento: fila.fechaVencimiento || null,
          cantidad: fila.cantidad || null,
          unidadMedidaId: fila.unidadMedidaId || null,
          potenciaDeclarada: fila.potenciaDeclarada || null,
          actividadDeclarada: fila.actividadDeclarada || null,
          costoUnitario: fila.costoUnitario || null,
          proveedorId: fila.proveedorId || null,
          textoDroga: fila.textoDroga || null,
        });

        if (res.status === "success") {
          locallyCreatedUnsavedRef.current.delete(id);
          if (editVersionRef.current.get(id) === versionAtStart) {
            dirtyRowIdsRef.current.delete(id);
          }
          setRowErrors((prev) => {
            if (!prev.has(id)) return prev;
            const next = new Map(prev);
            next.delete(id);
            return next;
          });
        } else if (res.status === "error") {
          setRowErrors((prev) => new Map(prev).set(id, res.message));
          if (res.fields && res.fields.length > 0 && formEl) {
            markInvalidFields(formEl, res.fields);
          }
        }
      });

    saveQueuesRef.current.set(id, nextPromise);
  }

  const filasValidas = useMemo(
    () => filas.filter((f) => f.estado.tipo === "lista" || f.estado.tipo === "se_suma"),
    [filas],
  );

  const gruposPreview = useMemo(() => {
    const map = new Map<
      string,
      {
        clave: string;
        drogaNombre: string;
        lote: string;
        proveedorRazonSocial: string | null;
        fechaVencimiento: string | null;
        unidadBaseSimbolo: string;
        cantidadTotalBase: string;
        sinCosto: boolean;
        esVencida: boolean;
        filas: FilaPlanillaConEstado[];
      }
    >();

    for (const f of filasValidas) {
      if (!f.drogaId || !f.lote) continue;
      const clave = claveGrupo(f.drogaId, f.lote, f.proveedorId);
      let g = map.get(clave);
      if (!g) {
        const esVencida = Boolean(
          f.fechaVencimiento && f.fechaVencimiento.trim() < jornadaActual,
        );
        g = {
          clave,
          drogaNombre: f.drogaNombre ?? "Droga",
          lote: f.lote.trim(),
          proveedorRazonSocial: f.proveedorRazonSocial,
          fechaVencimiento: f.fechaVencimiento,
          unidadBaseSimbolo: f.unidadBaseSimbolo ?? f.unidadSimbolo ?? "",
          cantidadTotalBase: "0",
          sinCosto: !f.costoUnitario || f.costoUnitario.trim() === "",
          esVencida,
          filas: [],
        };
        map.set(clave, g);
      }
      g.filas.push(f);
      try {
        const cantToAdd = f.cantidadBase ?? f.cantidad;
        if (cantToAdd) {
          g.cantidadTotalBase = dec(g.cantidadTotalBase).plus(dec(cantToAdd)).toString();
        }
      } catch {}
      if (f.costoUnitario && f.costoUnitario.trim() !== "") {
        g.sinCosto = false;
      }
    }
    return Array.from(map.values());
  }, [filasValidas, jornadaActual]);

  function handleConfirmarPasarAStock() {
    startTransitionPasar(async () => {
      await Promise.allSettled([...saveQueuesRef.current.values()]);
      const datos = new FormData();
      let pedirOperador = operador.requierePin("stock.partida.ingresar");
      let errorOperador: string | undefined;
      let resultado: PasarAStockState;

      for (;;) {
        if (pedirOperador) {
          const campos = await operador.pedir(errorOperador);
          if (!campos) return;
          for (const [campo, valor] of Object.entries(campos)) datos.set(campo, valor);
        }
        resultado = await pasarAStockAction({ status: "idle" }, datos);
        if (resultado.status === "operador-required") {
          pedirOperador = true;
          errorOperador = undefined;
        } else if (
          resultado.status === "error" &&
          "fields" in resultado &&
          (resultado as { fields?: string[] }).fields?.includes(CAMPO_OPERADOR_PIN)
        ) {
          pedirOperador = true;
          errorOperador = resultado.message;
        } else {
          break;
        }
      }
      setResultadoPasar(resultado);
    });
  }

  return (
    <div className="flex flex-col gap-8">
      {abierto ? (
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
      ) : null}

      <dialog
        ref={dialogRef}
        className={DIALOG_CLASS}
        onClose={() => {
          setApertura((n) => n + 1);
          setResultadoPasar(null);
        }}
      >
        <div key={apertura} className="flex flex-col gap-4 p-5">
          <div className="flex items-start justify-between gap-3 border-b border-zinc-200 pb-3 dark:border-zinc-800">
            <div>
              <h3 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                {resultadoPasar ? "Resultado de pasar a stock" : "Pasar filas a stock"}
              </h3>
              <p className="text-xs text-zinc-500">
                {resultadoPasar
                  ? resultadoPasar.status === "success"
                    ? resultadoPasar.message
                    : "Ocurrió un error al procesar el pase a stock."
                  : `${filasValidas.length} fila${filasValidas.length === 1 ? "" : "s"} lista${filasValidas.length === 1 ? "" : "s"} se agruparán en ${gruposPreview.length} partida${gruposPreview.length === 1 ? "" : "s"}.`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="Cerrar diálogo"
              className="btn btn-ghost btn-sm"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>

          {resultadoPasar ? (
            <div className="flex flex-col gap-4">
              {resultadoPasar.status === "success" ? (
                <div className="flex flex-col gap-2 max-h-96 overflow-y-auto">
                  {resultadoPasar.resultados.map((r, i) => (
                    <div
                      key={r.grupoClave || i}
                      className="flex items-center justify-between rounded-md border border-zinc-200 bg-zinc-50 p-3 text-sm dark:border-zinc-800 dark:bg-zinc-800/40"
                    >
                      <div className="flex flex-col">
                        <span className="font-medium text-zinc-900 dark:text-zinc-100">
                          {r.drogaNombre} · Lote {r.lote}
                        </span>
                        {r.ok ? (
                          <span className="text-xs text-emerald-600 dark:text-emerald-400">
                            Partida creada / actualizada
                          </span>
                        ) : (
                          <span className="text-xs text-red-600 dark:text-red-400">
                            {r.error}
                          </span>
                        )}
                      </div>
                      {r.ok ? (
                        <ToneBadge tone="success">Pasada</ToneBadge>
                      ) : (
                        <ToneBadge tone="danger">Error</ToneBadge>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-md border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
                  <p className="font-medium">{(resultadoPasar as { message?: string }).message ?? "Error"}</p>
                </div>
              )}

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => dialogRef.current?.close()}
                  className="btn btn-secondary btn-sm"
                >
                  Cerrar
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2 max-h-96 overflow-y-auto">
                {gruposPreview.map((g) => (
                  <div
                    key={g.clave}
                    className="flex flex-col gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 p-3 text-sm dark:border-zinc-800 dark:bg-zinc-800/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                        {g.drogaNombre}
                      </span>
                      <span className="text-xs text-zinc-500 font-mono">
                        Lote: {g.lote}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
                      <span>Total: {g.cantidadTotalBase} {g.unidadBaseSimbolo}</span>
                      <span>·</span>
                      <span>{g.proveedorRazonSocial ?? "Sin proveedor"}</span>
                      {g.fechaVencimiento ? (
                        <>
                          <span>·</span>
                          <span>Vto: {formatVencimientoLote(g.fechaVencimiento)}</span>
                        </>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {g.sinCosto ? (
                        <span className="inline-flex items-center text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                          Sin costo (tomará costo vigente de proveedor o $0)
                        </span>
                      ) : null}
                      {g.esVencida ? (
                        <span className="inline-flex items-center text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800">
                          Vencida (quedará vencida con saldo)
                        </span>
                      ) : null}
                      {g.filas.length > 1 ? (
                        <span className="inline-flex items-center text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded px-1.5 py-0.5 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800">
                          Suma {g.filas.length} filas
                        </span>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => dialogRef.current?.close()}
                  className="btn btn-ghost btn-sm"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmarPasarAStock}
                  disabled={isPendingPasar || gruposPreview.length === 0}
                  className="btn btn-primary btn-sm"
                >
                  {isPendingPasar ? (
                    <>
                      <Loader2 className="size-4 animate-spin" aria-hidden />
                      <span>Pasando a stock...</span>
                    </>
                  ) : (
                    <span>Confirmar y pasar a stock</span>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </dialog>

      <dialog
        ref={importDialogRef}
        className={DIALOG_CLASS}
        onClose={() => setAperturaImport((n) => n + 1)}
      >
        <div key={aperturaImport} className="flex flex-col gap-4 p-5">
          <div className="flex items-start justify-between gap-3 border-b border-zinc-200 pb-3 dark:border-zinc-800">
            <div>
              <h3 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                Importar planilla desde Excel
              </h3>
              <p className="text-xs text-zinc-500">
                Cargá un archivo .xlsx con el relevamiento físico. Se agregará como filas a la planilla.
              </p>
            </div>
            <button
              type="button"
              onClick={() => importDialogRef.current?.close()}
              aria-label="Cerrar diálogo"
              className="btn btn-ghost btn-sm"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>

          <ImportarExcelDialogForm
            onImportado={(resultado) => {
              setUltimoResultadoImport(resultado);
            }}
            onCerrar={() => importDialogRef.current?.close()}
          />
        </div>
      </dialog>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Partidas pasadas a stock ({partidas.length})
          </h2>
          <p className="text-xs text-zinc-500">
            Partidas creadas o sumadas durante el relevamiento inicial.
          </p>
        </div>

        {partidas.length === 0 ? (
          <div className="rounded-lg border border-dashed border-zinc-300 p-6 text-center text-sm text-zinc-500 dark:border-zinc-700">
            Todavía no se pasó ninguna partida a stock.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs font-semibold uppercase text-zinc-500 dark:border-zinc-800 dark:bg-zinc-800/50">
                <tr>
                  <th className="px-4 py-2.5">Droga</th>
                  <th className="px-4 py-2.5">Lote</th>
                  <th className="px-4 py-2.5">Proveedor</th>
                  <th className="px-4 py-2.5">Vencimiento</th>
                  <th className="px-4 py-2.5 text-right">Inicial</th>
                  <th className="px-4 py-2.5 text-right">Disponible</th>
                  <th className="px-4 py-2.5 text-center">Estado</th>
                  {abierto && (puedeCorregirPartida || puedeCorregirCosto) ? (
                    <th className="px-4 py-2.5 text-right">Acciones</th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {partidas.map((p) => (
                  <tr key={p.id} className="hover:bg-zinc-50/50 dark:hover:bg-zinc-800/30">
                    <td className="px-4 py-2.5 font-medium text-zinc-900 dark:text-zinc-100">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>{p.drogaNombre}</span>
                        {p.anulada ? (
                          <ToneBadge tone="neutral">Anulada</ToneBadge>
                        ) : null}
                        {p.sinCosto ? (
                          <span className="text-[10px] font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded px-1 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                            Sin costo
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-zinc-700 dark:text-zinc-300">
                      {p.lote}
                    </td>
                    <td className="px-4 py-2.5 text-zinc-600 dark:text-zinc-400">
                      {p.proveedorRazonSocial ?? "Sin proveedor"}
                    </td>
                    <td className="px-4 py-2.5 text-zinc-600 dark:text-zinc-400">
                      {p.fechaVencimiento ? formatVencimientoLote(p.fechaVencimiento) : "No vence"}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-zinc-900 dark:text-zinc-100">
                      {p.cantidadInicial} {p.unidadSimbolo}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-zinc-900 dark:text-zinc-100">
                      {p.cantidadDisponible} {p.unidadSimbolo}
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <ToneBadge tone={p.usada ? "warn" : "success"}>
                        {p.usada ? "En uso" : "Sin uso"}
                      </ToneBadge>
                    </td>
                    {abierto && (puedeCorregirPartida || puedeCorregirCosto) ? (
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => abrirCorreccion(p)}
                          className="btn btn-secondary btn-sm"
                        >
                          Corregir
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <dialog
        ref={dialogCorreccionRef}
        onClose={cerrarCorreccion}
        className={DIALOG_CLASS}
        aria-labelledby="dialog-corregir-partida-titulo"
      >
        {partidaACorregir ? (
          <DialogCorregirPartidaContent
            partida={partidaACorregir}
            drogas={drogas}
            proveedores={proveedores}
            unidades={unidades}
            dts={dts}
            operadorEsDt={operadorEsDt}
            puedeCorregirCosto={puedeCorregirCosto}
            puedeCorregirPartida={puedeCorregirPartida}
            onClose={cerrarCorreccion}
          />
        ) : null}
      </dialog>

      <section className="flex flex-col gap-2 rounded-lg border border-zinc-200 bg-zinc-50/50 p-4 dark:border-zinc-800 dark:bg-zinc-800/20">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Faltan cargar ({faltanCargar.length})
          </h2>
          <span className="text-xs text-zinc-500">Informativo: no bloquea el relevamiento</span>
        </div>
        <p className="text-xs text-zinc-500">
          Drogas activas sin partida de existencia inicial y sin filas en la planilla.
        </p>
        {faltanCargar.length === 0 ? (
          <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
            Todas las drogas activas tienen existencia inicial o están en la planilla.
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {faltanCargar.map((d) => (
              <span
                key={d.id}
                className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-white px-2 py-0.5 text-xs text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
              >
                <span>{d.nombre}</span>
                <span className="text-[10px] text-zinc-400 font-mono">({d.unidad_base_simbolo})</span>
              </span>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

