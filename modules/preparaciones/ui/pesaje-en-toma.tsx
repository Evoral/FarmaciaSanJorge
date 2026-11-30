"use client";

/**
 * The pesada en la ficha (openspec/specs/pesada-real/spec.md "Pesada en la ficha", migration 0090): on a Pendiente ítem of the
 * toma workspace (/preparaciones/recetas/[recetaId]) the lab fills in its ficha técnica WHILE weighing, línea by
 * línea, instead of at the end in a dialog:
 *   - the lot of every línea: a selector with the droga's eligible partidas in consumption order (abiertas first,
 *     then FEFO), the oldest preselected (`lotesPorDefecto`); with partidas of different purity each option shows it.
 *     When the chosen lot does not cover the línea, "Agregar otro lote" adds another: the chosen lots are drained in
 *     consumption order whatever the order they were picked in (the server's `repartirPesadaReal`). "A pesar" is the
 *     PHYSICAL weight over the chosen lots (purity-corrected, rounded to the balance; the active is the "Teórica"
 *     next to it); split over several lots, each lot's row shows its own share;
 *   - "Cantidad real pesada": what the balance showed (prefilled with the expected weight rounded to the balance,
 *     following the lots until typed; deviation and tolerance under it), or an enrase manual línea's quantity;
 *   - the INV-S18 motivo, only when asked;
 *   - the excipiente used (migration 0092, openspec/specs/excipiente-preparacion/spec.md): a buscador of the drogas of clase
 *     EXCIPIENTE (type to filter, never free text) and its quantity in the droga's unidad base; once one is chosen
 *     its quantity is required to confirm. Reserved oldest lot first with the drogas;
 *   - below it, with the same mechanics (migration 0110, openspec/specs/insumos-preparacion/spec.md): the "Material"
 *     (a buscador of the drogas of clase MATERIAL; for a CAPSULA ítem its quantity is pre-filled with the number of
 *     cápsulas, ignored until a material is chosen) and any number of insumos adicionales ("Agregar insumo", drogas
 *     of clase EXCIPIENTE or MATERIAL), each with its quantity in the droga's unidad base; the whole list is saved
 *     as it changes (`guardarInsumosBorradorAction`).
 * Each línea is saved as soon as it changes (a lot) or its field is left (`guardarBorradorPesadaAction`), so nothing
 * typed is lost. "Marcar como preparada" (`MarcarPreparadaDialog`, in the ítem's footer) only confirms: it lists what
 * was loaded, asks the DT co-firma when a pesada is outside the tolerance and re-authentication, and sends the same
 * fields as before to `reservarStockAction`, which re-validates everything under its locks.
 *
 * `PesajeProvider` holds the state shared by the table (card body) and the dialog (card footer); the plan and the
 * tolerance come from ./confirmar-form.tsx's pure helpers, so both flows compute the same.
 */
import { createContext, useActionState, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { CircleAlert, FlaskConical, Info, Plus, Trash2, TriangleAlert, X } from "lucide-react";
import { Decimal } from "@/shared/decimal";
import { convertirCantidad } from "@/shared/decimal/convertir-unidad";
import { formatNumero, formatStockEntero } from "@/shared/format/cantidad";
import { formatPotencia } from "@/shared/format/potencia";
import { formatVencimientoLote } from "@/shared/format/fecha";
import { AYUDA_NUMERO, numeroParaInput } from "@/shared/decimal/numero-ingresado";
import { NumeroInput } from "@/shared/ui/numero-input";
import { agregarYEnfocar, filaDeLista } from "@/shared/ui/enfocar-al-agregar";
import { ToneBadge } from "@/shared/ui/status-badge";
import { CoFirmaDt } from "@/shared/ui/co-firma-dt";
import { toast } from "@/shared/ui/toast";
import { useFormSubmit } from "@/shared/ui/use-form-submit";
import { ReauthAwareForm } from "@/modules/auth/ui/reauth-aware-form";
import { Combobox, filtrarOpciones, type ComboboxOption } from "@/shared/ui/combobox";
import { ordenarParaConsumo } from "@/modules/stock/domain/reparto";
import { estadoVencimientoPartida } from "@/modules/stock/domain/vencimiento-partida";
import type { DatosConfirmacion, LineaPantalla } from "../application/datos-confirmacion";
import type { LineaDeFichaToma } from "../application/get-toma-receta";
import { precisionDeLinea, sugerenciaPesadaReal, unidadDePesada } from "../domain/pesada-real";
import { partidasCompatiblesConLinea } from "../domain/reparto-linea";
import { avisoExcipienteUi, cantidadExcipienteAPesar, pesoDeDrogas, textoDesglosePorUnidad, type ExcipienteAPesar, type LineaConPeso } from "../domain/excipiente-por-unidad";
import { AvisoBajoLaBalanza } from "./aviso-bajo-la-balanza";
import { cantidadRealDesdeServidor, cantidadRealParaServidor, cantidadValida, lotesPorDefecto, pesadaDeLinea, planDeLinea, type PesadaDeLinea, type PlanDeLinea } from "./confirmar-form";
import { CantidadFicha, LotesVencidos, Vacio, conExceso } from "./lineas-ficha-tabla";
import type { TipoInsumo } from "../domain/insumo";
import { guardarBorradorPesadaAction, guardarExcipienteBorradorAction, guardarInsumosBorradorAction, reservarStockAction } from "./actions";
import { IDLE_STATE } from "./action-state";

type EstadoGuardado = "guardando" | "guardado" | "error";

type DatosInsumos = NonNullable<DatosConfirmacion["insumos"]>;

/** One row of the material / insumos adicionales (migration 0110); `clave` is the client's stable key. */
interface FilaInsumo {
  clave: string;
  tipo: TipoInsumo;
  drogaId: string | null;
  cantidad: string;
}

interface PesajeContexto {
  datos: DatosConfirmacion;
  elegidas: Record<string, string[]>;
  reales: Record<string, string>;
  manuales: Record<string, string>;
  equivalenciaManuales: Record<string, boolean>;
  motivos: Record<string, string>;
  planes: PlanDeLinea[];
  pesadas: (PesadaDeLinea | null)[];
  guardados: Record<string, { estado: EstadoGuardado; mensaje?: string }>;
  /** Replaces a línea's lots (in order) and saves it. */
  setLotes: (lineaId: string, ids: string[]) => void;
  setReal: (lineaId: string, valor: string) => void;
  setManual: (lineaId: string, valor: string) => void;
  setEquivalenciaManual: (lineaId: string, valor: boolean) => void;
  setMotivo: (lineaId: string, valor: string) => void;
  /** Saves the línea's draft (a field was left); `CLAVE_EXCIPIENTE` saves the excipiente's. */
  guardar: (lineaId: string) => void;
  excipiente: {
    opciones: NonNullable<DatosConfirmacion["excipiente"]>["opciones"];
    drogaId: string | null;
    cantidad: string;
    /** The ítem's units (migration 0113); `null` when its forma is not counted by units: c.s.p. only. */
    unidades: NonNullable<DatosConfirmacion["excipiente"]>["unidades"];
    /** `cantidad` is one unit's weight instead of the preparado's (c.s.p.). */
    porUnidad: boolean;
    /** Chooses (or clears) the excipiente and saves it. */
    setDroga: (drogaId: string | null) => void;
    setCantidad: (valor: string) => void;
    /** Switches between per unidad and c.s.p. and saves it. */
    setPorUnidad: (porUnidad: boolean) => void;
  } | null;
  /** The material (always the first row) and the insumos adicionales (migration 0110). */
  insumos: {
    opciones: DatosInsumos["opciones"];
    /** The ítem's number of cápsulas (CAPSULA forma), the Material's pre-fill; `null` otherwise. */
    capsulas: string | null;
    filas: FilaInsumo[];
    /** Chooses (or clears) a row's droga and saves the list. */
    setDroga: (clave: string, drogaId: string | null) => void;
    setCantidad: (clave: string, valor: string) => void;
    /** Adds an empty insumo adicional row (saved once its droga is chosen). */
    agregar: () => void;
    /** Removes an insumo adicional row and saves the list. */
    quitar: (clave: string) => void;
  } | null;
}

/** The excipiente's key in the save versions/states (never a línea id: those are uuids). */
const CLAVE_EXCIPIENTE = "excipiente";
/** The insumos list's key in the save versions/states, and the Material row's own key. */
const CLAVE_INSUMOS = "insumos";
const CLAVE_MATERIAL = "material";

/** The draft's rows still listed (the Material first, always present), the Material pre-filled with the cápsulas. */
function filasInsumoIniciales(insumos: DatosInsumos | undefined): FilaInsumo[] {
  if (!insumos) return [];
  const listada = (drogaId: string | null, tipo: TipoInsumo) =>
    drogaId && insumos.opciones.some((o) => o.id === drogaId && (tipo === "ADICIONAL" || o.clase === "MATERIAL")) ? drogaId : null;
  const material = insumos.borrador.find((b) => b.tipo === "MATERIAL");
  const adicionales = insumos.borrador.filter((b) => b.tipo === "ADICIONAL" && listada(b.drogaId, "ADICIONAL"));
  return [
    {
      clave: CLAVE_MATERIAL,
      tipo: "MATERIAL",
      drogaId: listada(material?.drogaId ?? null, "MATERIAL"),
      cantidad: material?.cantidad ? numeroParaInput(material.cantidad) : (insumos.capsulas ?? ""),
    },
    ...adicionales.map((b, i) => ({ clave: `adicional-${i}`, tipo: "ADICIONAL" as const, drogaId: b.drogaId, cantidad: numeroParaInput(b.cantidad) })),
  ];
}

/** The drogas used by the other rows and the excipiente, as a stable key ("id,id"): a row's buscador never offers them. */
function drogasUsadasPorOtras(filas: readonly FilaInsumo[], clave: string, excipienteId: string | null): string {
  return [excipienteId, ...filas.filter((f) => f.clave !== clave).map((f) => f.drogaId)]
    .filter((id): id is string => Boolean(id))
    .sort()
    .join(",");
}

const Contexto = createContext<PesajeContexto | null>(null);

function usePesaje(): PesajeContexto {
  const contexto = useContext(Contexto);
  if (!contexto) throw new Error("PesajeProvider missing");
  return contexto;
}

/** The draft's lots still eligible, else the default ones (`lotesPorDefecto`: the automatic plan's, else the oldest). */
function lotesIniciales(linea: LineaPantalla, jornada: string): string[] {
  const guardadas = (linea.reserva?.partidaIds ?? []).filter((id) => linea.partidasElegibles.some((p) => p.id === id));
  return guardadas.length > 0 ? guardadas : lotesPorDefecto({ ...linea, reserva: null }, jornada);
}

export function PesajeProvider({ datos, children }: { datos: DatosConfirmacion; children: ReactNode }) {
  const [elegidas, setElegidas] = useState<Record<string, string[]>>(() => Object.fromEntries(datos.lineas.map((l) => [l.id, lotesIniciales(l, datos.jornadaActual)])));
  const [reales, setReales] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      datos.lineas.flatMap((l) =>
        l.reserva?.cantidadReal ? [[l.id, cantidadRealDesdeServidor(l.reserva.cantidadReal, unidadDePesada(l.unidad, l.unidadStock))]] : [],
      ),
    ),
  );
  const [manuales, setManuales] = useState<Record<string, string>>(() =>
    Object.fromEntries(datos.lineas.flatMap((l) => (l.reserva?.cantidadManual ? [[l.id, numeroParaInput(l.reserva.cantidadManual)]] : []))),
  );
  const [equivalenciaManuales, setEquivalenciaManuales] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(datos.lineas.map((l) => [l.id, Boolean(l.reserva?.equivalenciaManual ?? l.sinEquivalencia)])),
  );
  const [motivos, setMotivos] = useState<Record<string, string>>(() =>
    Object.fromEntries(datos.lineas.flatMap((l) => (l.reserva?.motivoAperturaAdicional ? [[l.id, l.reserva.motivoAperturaAdicional]] : []))),
  );
  const opcionesExcipiente = datos.excipiente?.opciones ?? [];
  const [excipienteId, setExcipienteId] = useState<string | null>(() => {
    const guardado = datos.excipiente?.borrador?.drogaId ?? null;
    return guardado && opcionesExcipiente.some((o) => o.id === guardado) ? guardado : null;
  });
  const [excipienteCantidad, setExcipienteCantidad] = useState(() => numeroParaInput(datos.excipiente?.borrador?.cantidad));
  const unidadesExcipiente = datos.excipiente?.unidades ?? null;
  const [excipientePorUnidad, setExcipientePorUnidad] = useState(() => unidadesExcipiente !== null && (datos.excipiente?.borrador?.porUnidad ?? false));
  const [filasInsumo, setFilasInsumo] = useState<FilaInsumo[]>(() => filasInsumoIniciales(datos.insumos));
  // New adicional rows' keys: never reused while the page lives.
  const siguienteAdicional = useRef(filasInsumo.length);
  // Bumped to save a línea: its hidden form submits after the render that carries the new values.
  const [versiones, setVersiones] = useState<Record<string, number>>({});
  const [guardados, setGuardados] = useState<Record<string, { estado: EstadoGuardado; mensaje?: string }>>({});

  const guardar = useCallback((lineaId: string) => setVersiones((prev) => ({ ...prev, [lineaId]: (prev[lineaId] ?? 0) + 1 })), []);
  const onEstado = useCallback((lineaId: string, estado: EstadoGuardado, mensaje?: string) => setGuardados((prev) => ({ ...prev, [lineaId]: { estado, mensaje } })), []);

  const planes = datos.lineas.map((linea) =>
    planDeLinea(linea, manuales[linea.id], elegidas[linea.id] ?? [], datos.jornadaActual, Boolean(equivalenciaManuales[linea.id])),
  );
  const pesadas = datos.lineas.map((linea, i) => pesadaDeLinea(linea, planes[i]!, reales[linea.id], datos, Boolean(equivalenciaManuales[linea.id])));

  const contexto: PesajeContexto = {
    datos,
    elegidas,
    reales,
    manuales,
    equivalenciaManuales,
    motivos,
    planes,
    pesadas,
    guardados,
    setLotes: (lineaId, ids) => {
      setElegidas((prev) => ({ ...prev, [lineaId]: ids }));
      guardar(lineaId);
    },
    setReal: (lineaId, valor) => setReales((prev) => ({ ...prev, [lineaId]: valor })),
    setManual: (lineaId, valor) => setManuales((prev) => ({ ...prev, [lineaId]: valor })),
    setEquivalenciaManual: (lineaId, valor) => setEquivalenciaManuales((prev) => ({ ...prev, [lineaId]: valor })),
    setMotivo: (lineaId, valor) => setMotivos((prev) => ({ ...prev, [lineaId]: valor })),
    guardar,
    excipiente: datos.excipiente
      ? {
          opciones: opcionesExcipiente,
          drogaId: excipienteId,
          cantidad: excipienteCantidad,
          unidades: unidadesExcipiente,
          porUnidad: excipientePorUnidad,
          setDroga: (drogaId) => {
            setExcipienteId(drogaId);
            guardar(CLAVE_EXCIPIENTE);
          },
          setCantidad: setExcipienteCantidad,
          setPorUnidad: (porUnidad) => {
            setExcipientePorUnidad(porUnidad);
            guardar(CLAVE_EXCIPIENTE);
          },
        }
      : null,
    insumos: datos.insumos
      ? {
          opciones: datos.insumos.opciones,
          capsulas: datos.insumos.capsulas,
          filas: filasInsumo,
          setDroga: (clave, drogaId) => {
            setFilasInsumo((prev) => prev.map((f) => (f.clave === clave ? { ...f, drogaId } : f)));
            guardar(CLAVE_INSUMOS);
          },
          setCantidad: (clave, valor) => setFilasInsumo((prev) => prev.map((f) => (f.clave === clave ? { ...f, cantidad: valor } : f))),
          agregar: () => {
            const clave = `adicional-${siguienteAdicional.current++}`;
            // Pre-filled with 1: an added insumo is usually the envase (one unit); anything else is corrected by hand.
            setFilasInsumo((prev) => [...prev, { clave, tipo: "ADICIONAL", drogaId: null, cantidad: "1" }]);
          },
          quitar: (clave) => {
            setFilasInsumo((prev) => prev.filter((f) => f.clave !== clave || f.tipo === "MATERIAL"));
            guardar(CLAVE_INSUMOS);
          },
        }
      : null,
  };

  return (
    <Contexto.Provider value={contexto}>
      {children}
      {datos.lineas.map((linea) => {
        const esManual = linea.esEnraseManual || Boolean(equivalenciaManuales[linea.id]);
        const unidadPesada = unidadDePesada(linea.unidad, linea.unidadStock);
        return (
          <BorradorLinea
            key={linea.id}
            lineaId={linea.id}
            partidaIds={elegidas[linea.id] ?? []}
            cantidadReal={esManual ? "" : cantidadRealParaServidor(reales[linea.id], unidadPesada)}
            cantidadManual={esManual ? (manuales[linea.id] ?? "") : ""}
            motivo={motivos[linea.id] ?? ""}
            version={versiones[linea.id] ?? 0}
            onEstado={onEstado}
          />
        );
      })}
      {datos.excipiente ? (
        <BorradorExcipiente
          fichaTecnicaId={datos.fichaTecnicaId}
          drogaId={excipienteId}
          cantidad={excipienteCantidad}
          porUnidad={excipientePorUnidad}
          version={versiones[CLAVE_EXCIPIENTE] ?? 0}
          onEstado={onEstado}
        />
      ) : null}
      {datos.insumos ? <BorradorInsumos fichaTecnicaId={datos.fichaTecnicaId} filas={filasInsumo} version={versiones[CLAVE_INSUMOS] ?? 0} onEstado={onEstado} /> : null}
    </Contexto.Provider>
  );
}

/**
 * The insumos list's hidden save form (migration 0110): same mechanics as `BorradorExcipiente`, the whole list each
 * time -- the Material when it has a droga or a quantity (the cápsulas' count), the adicionales with a droga.
 */
function BorradorInsumos({
  fichaTecnicaId,
  filas,
  version,
  onEstado,
}: {
  fichaTecnicaId: string;
  filas: readonly FilaInsumo[];
  version: number;
  onEstado: (clave: string, estado: EstadoGuardado, mensaje?: string) => void;
}) {
  const [state, formAction, isPending] = useActionState(guardarInsumosBorradorAction, IDLE_STATE);
  const { onSubmit } = useFormSubmit(formAction, { estado: state, accion: "preparaciones.confirmar" });
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (version > 0) formRef.current?.requestSubmit();
  }, [version]);

  useEffect(() => {
    if (isPending) onEstado(CLAVE_INSUMOS, "guardando");
    else if (state.status === "success") onEstado(CLAVE_INSUMOS, "guardado");
    else if (state.status === "error") onEstado(CLAVE_INSUMOS, "error", state.message);
  }, [isPending, state, onEstado]);

  const aGuardar = filas.filter((f) => f.drogaId || (f.tipo === "MATERIAL" && f.cantidad.trim()));
  return (
    <form ref={formRef} action={formAction} onSubmit={onSubmit} hidden>
      <input type="hidden" name="fichaTecnicaId" value={fichaTecnicaId} />
      {aGuardar.map((f) => (
        <CamposInsumo key={f.clave} fila={f} />
      ))}
    </form>
  );
}

/** One insumo row as the forms send it: parallel fields, in order (`insumosDe` in ./actions.ts). */
function CamposInsumo({ fila }: { fila: FilaInsumo }) {
  return (
    <>
      <input type="hidden" name="insumoTipo" value={fila.tipo} />
      <input type="hidden" name="insumoDrogaId" value={fila.drogaId ?? ""} />
      <input type="hidden" name="insumoCantidad" value={fila.cantidad} />
    </>
  );
}

/** The excipiente's hidden save form (migration 0092): same mechanics as `BorradorLinea`. */
function BorradorExcipiente({
  fichaTecnicaId,
  drogaId,
  cantidad,
  porUnidad,
  version,
  onEstado,
}: {
  fichaTecnicaId: string;
  drogaId: string | null;
  cantidad: string;
  porUnidad: boolean;
  version: number;
  onEstado: (clave: string, estado: EstadoGuardado, mensaje?: string) => void;
}) {
  const [state, formAction, isPending] = useActionState(guardarExcipienteBorradorAction, IDLE_STATE);
  const { onSubmit } = useFormSubmit(formAction, { estado: state, accion: "preparaciones.confirmar" });
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (version > 0) formRef.current?.requestSubmit();
  }, [version]);

  useEffect(() => {
    if (isPending) onEstado(CLAVE_EXCIPIENTE, "guardando");
    else if (state.status === "success") onEstado(CLAVE_EXCIPIENTE, "guardado");
    else if (state.status === "error") onEstado(CLAVE_EXCIPIENTE, "error", state.message);
  }, [isPending, state, onEstado]);

  return (
    <form ref={formRef} action={formAction} onSubmit={onSubmit} hidden>
      <input type="hidden" name="fichaTecnicaId" value={fichaTecnicaId} />
      <input type="hidden" name="excipienteDrogaId" value={drogaId ?? ""} />
      <input type="hidden" name="excipienteCantidad" value={drogaId ? cantidad : ""} />
      {porUnidad ? <input type="hidden" name="excipientePorUnidad" value="on" /> : null}
    </form>
  );
}

/** One línea's hidden save form: submitted whenever `version` changes (operator prompt on a cuenta de sector, like the excipiente). */
function BorradorLinea({
  lineaId,
  partidaIds,
  cantidadReal,
  cantidadManual,
  motivo,
  version,
  onEstado,
}: {
  lineaId: string;
  partidaIds: readonly string[];
  cantidadReal: string;
  cantidadManual: string;
  motivo: string;
  version: number;
  onEstado: (lineaId: string, estado: EstadoGuardado, mensaje?: string) => void;
}) {
  const [state, formAction, isPending] = useActionState(guardarBorradorPesadaAction, IDLE_STATE);
  const { onSubmit } = useFormSubmit(formAction, { estado: state, accion: "preparaciones.confirmar" });
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (version > 0) formRef.current?.requestSubmit();
  }, [version]);

  useEffect(() => {
    if (isPending) onEstado(lineaId, "guardando");
    else if (state.status === "success") onEstado(lineaId, "guardado");
    else if (state.status === "error") onEstado(lineaId, "error", state.message);
  }, [isPending, state, lineaId, onEstado]);

  return (
    <form ref={formRef} action={formAction} onSubmit={onSubmit} hidden>
      <input type="hidden" name="lineaPesajeId" value={lineaId} />
      {partidaIds.map((id) => (
        <input key={id} type="hidden" name="partidaIds" value={id} />
      ))}
      <input type="hidden" name="cantidadReal" value={cantidadReal} />
      <input type="hidden" name="cantidadManual" value={cantidadManual} />
      <input type="hidden" name="motivoAperturaAdicional" value={motivo} />
    </form>
  );
}

/** The ficha's líneas with their lots and "Cantidad real pesada". `lineasFicha`: the saved ficha's display data (teórica, exceso, vencidas), matched by `orden`. */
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
  // "A pesar": the physical weight over the chosen lots, rounded to the balance (exact below one division, P13); the ficha's active only while no lot covers the línea.
  const aPesar = planOk
    ? sugerenciaPesadaReal(
        esActividad || esEquivalenciaManual ? new Decimal(planOk.totalFisico) : convertirCantidad(new Decimal(planOk.totalFisico), linea.unidadStock, linea.unidad),
        precision,
      ).toFixed()
    : linea.cantidadAPesar;
  const aPesarSimbolo = planOk && (esActividad || esEquivalenciaManual) ? linea.unidadStock.simbolo : linea.unidadSimbolo;
  // What to weigh from each lot: only when the línea is split over several, otherwise it is "A pesar" itself.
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

/**
 * The excipiente used: a buscador of the catalog's excipientes (filters as typed; only a listed one can be chosen)
 * and its quantity in the droga's unidad base, in the "Cantidad real pesada" column. Saved when chosen / left.
 */
function FilaExcipiente({ columnas }: { columnas: number }) {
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

/**
 * The excipiente's buscador: only drogas of clase EXCIPIENTE (`listExcipientesParaToma`). Shared by the ficha and
 * "Marcar como preparada"; in the dialog its list floats over the dialog's edge instead of being clipped by it.
 */
function BuscadorExcipiente({ flotante = false }: { flotante?: boolean }) {
  const { excipiente } = usePesaje();
  const opciones = excipiente?.opciones;
  // The app's standard local search (accents, case, synonyms, a capped list), as every droga buscador.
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

/**
 * The excipiente to weigh (unidad base): the weight typed (the preparado's, or one unit's) minus the ficha's drogas, as the
 * reserva computes it (`cantidadExcipienteAPesar`); `null` until a quantity is valid.
 */
function excipienteAPesar(excipiente: NonNullable<PesajeContexto["excipiente"]>, lineas: readonly LineaConPeso[]): ExcipienteAPesar | null {
  const cantidad = cantidadValida(excipiente.cantidad);
  const elegido = excipiente.opciones.find((o) => o.id === excipiente.drogaId);
  if (cantidad === null || !elegido) return null;
  return cantidadExcipienteAPesar({
    cantidad,
    unidades: excipiente.porUnidad ? excipiente.unidades : null,
    pesoDrogas: pesoDeDrogas(lineas),
    unidad: elegido.unidad,
  });
}

/**
 * The chosen excipiente's weight (unidad base), saved when left or on Enter; nothing until one is chosen. In a forma
 * counted by units it is typed per unidad (one cápsula) or as c.s.p. (the preparado, migration 0113); below, the drogas subtracted and the
 * excipiente to weigh.
 */
function CantidadExcipiente() {
  const { excipiente, guardar, guardados, datos } = usePesaje();
  const id = useId();
  if (!excipiente) return null;
  const elegido = excipiente.opciones.find((o) => o.id === excipiente.drogaId) ?? null;
  if (!elegido) return null;
  const guardado = guardados[CLAVE_EXCIPIENTE];
  const faltaCantidad = cantidadValida(excipiente.cantidad) === null;
  const unidades = excipiente.porUnidad ? excipiente.unidades : null;
  const aPesar = excipienteAPesar(excipiente, datos.lineas);
  const simbolo = elegido.unidadSimbolo;
  const sinStock = aPesar ? faltanteDeStock(elegido.disponible, aPesar.total) !== null : false;

  // One column with shared left/right edges (field, toggle, summary), so it reads the same on a desktop cell, a tablet
  // or a phone: 18rem (a definite width, so the table cell does not squeeze it), never wider than its container. The
  // field comes first, its label beside it, so it lines up with the excipiente's buscador in the same row.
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
          // The subtraction as two columns: concept on the left, value on the right edge of the field.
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
          <p className={avisoExcipienteUi(datos.lineas) ? "text-amber-700 dark:text-amber-300" : undefined}>
            {avisoExcipienteUi(datos.lineas) ?? "Las drogas no están todas en peso: no se restan."} A pesar:{" "}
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

/**
 * The Material row and the insumos adicionales (migration 0110), under the excipiente and like it: a buscador and the
 * quantity in the droga's unidad base, in the "Cantidad real pesada" column; then "Agregar insumo" and the list's
 * save state. Saved when a droga is chosen / a row removed / a quantity left.
 */
function FilasInsumos({ columnas }: { columnas: number }) {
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

/** "Agregar insumo" (only when the catalog has excipientes or materiales) and the insumos list's save state. */
function AgregarInsumo() {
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

/**
 * A row's buscador: the Material and an adicional list only drogas of clase MATERIAL (one excipiente for now: it has
 * its own row), never one already used by another row or the excipiente. An adicional row can be removed (while not
 * reserved: once reserved the ficha is no longer editable).
 */
function BuscadorInsumo({ fila, flotante = false }: { fila: FilaInsumo; flotante?: boolean }) {
  const { insumos, excipiente } = usePesaje();
  const todas = insumos?.opciones;
  const usadas = drogasUsadasPorOtras(insumos?.filas ?? [], fila.clave, excipiente?.drogaId ?? null);
  // Only clase MATERIAL. Stable while nothing else changes.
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

/**
 * A row's quantity (the chosen droga's unidad base, its symbol from the droga), saved when left or on Enter; nothing
 * until a droga is chosen -- except the Material of a CAPSULA ítem, pre-filled with the cápsulas and ignored until a
 * material is chosen.
 */
function CantidadInsumo({ fila }: { fila: FilaInsumo }) {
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

/** What `requerido` (unidad base) exceeds the droga's available stock by; `null` when covered or not typed yet. */
function faltanteDeStock(disponible: string, requerido: Decimal | null): Decimal | null {
  if (!requerido || !requerido.greaterThan(0)) return null;
  const falta = requerido.minus(new Decimal(disponible));
  return falta.greaterThan(0) ? falta : null;
}

function TextoSinStock({ disponible, simbolo }: { disponible: string; simbolo: string }) {
  return (
    <span className="block text-red-700 dark:text-red-300">
      Stock insuficiente: hay {formatNumero(disponible)} {simbolo} disponibles.
    </span>
  );
}

/**
 * "251138 · 5 kg disp." plus the purity (when the droga's lots declare one) and "abierta" / the date of a lot por vencer.
 * An elaborated lot leads with the name the farmacéutico gave it ("Clonazepam 1:100 · FSJ-DIL-0001 · 9 g disp."): the
 * name already tells its purity, which is left out.
 */
function etiquetaLote(p: LineaPantalla["partidasElegibles"][number], conPureza: boolean, datos: DatosConfirmacion): string {
  const partes = [...(p.nombreElaborado ? [p.nombreElaborado] : []), p.lote, `${formatStockEntero(p.cantidadDisponible, p.unidadSimbolo)} disp.`];
  if (conPureza && !p.nombreElaborado) {
    partes.push(
      p.actividadDeclarada != null
        ? `${formatNumero(p.actividadDeclarada)} U.I./g`
        : formatPotencia(p.potenciaDeclarada),
    );
  }
  if (p.fechaApertura) partes.push("abierta");
  if (p.fechaVencimiento && estadoVencimientoPartida(p.fechaVencimiento, datos.jornadaActual, datos.diasAlertaVencimiento) === "POR_VENCER") {
    partes.push(`vence ${formatVencimientoLote(p.fechaVencimiento)}`);
  }
  return partes.join(" · ");
}

function CantidadDeLote({ cantidad, simbolo }: { cantidad: string; simbolo: string }) {
  return <CantidadFicha valor={cantidad} simbolo={simbolo} classNameSimbolo="font-normal text-zinc-500" />;
}

/** The línea's "Cantidad real pesada" field: the balance's reading (non-manual) or the enrase manual quantity. Saved when left. */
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

/**
 * "Marcar como preparada": confirms what the ficha holds -- one row per línea with its lot(s) and real weighing --,
 * adds the DT co-firma when a pesada is outside the tolerance, and reserves the stock (`reservarStockAction`, behind
 * re-authentication). Native `<dialog>` like ./continuar-preparacion-dialog.tsx; a click on the backdrop does not close it.
 */
export function MarcarPreparadaDialog({ itemNombre }: { itemNombre: string }) {
  const { datos, elegidas, reales, manuales, equivalenciaManuales, motivos, planes, pesadas, excipiente, insumos, setMotivo, guardar } = usePesaje();
  const excipienteElegido = excipiente?.opciones.find((o) => o.id === excipiente.drogaId) ?? null;
  const aPesarExcipiente = excipiente ? excipienteAPesar(excipiente, datos.lineas) : null;
  const avisoUiExcipiente = avisoExcipienteUi(datos.lineas);
  const faltaExcipiente = excipienteElegido !== null && cantidadValida(excipiente?.cantidad) === null;
  // Material and insumos adicionales (migration 0110): a chosen one needs its quantity; a quantity alone is ignored.
  const filasInsumo = insumos?.filas ?? [];
  const insumoSinCantidad = (f: FilaInsumo) => f.drogaId !== null && cantidadValida(f.cantidad) === null;
  // A chosen material / insumo / excipiente beyond its stock: warned in the ficha, refused here before the server does.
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
  // INV-S18: asked here as well (same draft as the ficha's field), red and blocking until typed.
  const lineasConMotivo = datos.lineas.filter((_, i) => {
    const plan = planes[i];
    return plan !== null && plan !== undefined && plan !== "elegir" && plan.ok && plan.requiereMotivo;
  });
  const faltaMotivo = lineasConMotivo.some((l) => !motivos[l.id]?.trim());
  const excipienteSinStock = excipienteElegido !== null && aPesarExcipiente !== null && faltanteDeStock(excipienteElegido.disponible, aPesarExcipiente.total) !== null;
  const sinStockInsumo = excipienteSinStock || filasInsumo.some(insumoSinStock);
  const bloqueada = lineasSinStock > 0 || faltaManual || sinLote || faltaExcipiente || filasInsumo.some(insumoSinCantidad) || faltaMotivo || sinStockInsumo;
  const loteDe = useMemo(() => new Map(datos.lineas.flatMap((l) => l.partidasElegibles.map((p) => [p.id, p.lote] as const))), [datos.lineas]);
  // No excipiente added in the ficha when the dialog opened: one more chance to add it here (same buscador, same draft).
  const [agregarExcipiente, setAgregarExcipiente] = useState(false);
  // The insumo rows with a droga when the dialog opened: listed read-only; the rest (and the ones added here) editable.
  const [insumosFijos, setInsumosFijos] = useState<ReadonlySet<string>>(() => new Set());
  const faltaMaterialFijo = filasInsumo.some((f) => f.tipo === "MATERIAL" && insumosFijos.has(f.clave) && insumoSinCantidad(f));
  const faltaInsumoFijo = filasInsumo.some((f) => f.tipo === "ADICIONAL" && insumosFijos.has(f.clave) && insumoSinCantidad(f));
  // Each opening mounts a fresh form: the native <dialog> stays mounted when closed, and so would the last submit's
  // error (useActionState) -- a refusal about a cápsula already changed must not greet the next opening.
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
          {/* An excipiente being added here shows its own "Ingresá la cantidad." next to the field. */}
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

/** An insumo already added in the ficha when "Marcar como preparada" opened: listed read-only, like the excipiente. */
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

/**
 * The second chance in "Marcar como preparada" (migration 0110, like E9): a Material not chosen in the ficha, or an
 * insumo adicional added here, with the same buscador and quantity -- the same draft as the ficha's rows.
 */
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
