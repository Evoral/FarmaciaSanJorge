"use client";

/**
 * Crear/editar/importar receta form (openspec/specs/importacion-receta-pdf/spec.md).
 * Client-side checks mirror domain/receta.ts for instant feedback; the server command remains authoritative.
 */
import { useActionState, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, Plus, RotateCcw, Save, Trash2, TriangleAlert } from "lucide-react";
import { ToneBadge } from "@/shared/ui/status-badge";
import { NumeroInput } from "@/shared/ui/numero-input";
import { agregarYEnfocar, filaDeLista } from "@/shared/ui/enfocar-al-agregar";
import { RecordarSinonimoSwitch } from "@/shared/ui/recordar-sinonimo-switch";
import { crearRecetaAction, domiciliosPacienteParaRecetaAction, editarRecetaAction, importarRecetaAction } from "./actions";
import { IDLE_STATE } from "./action-state";
import type { RecetaActionState } from "./action-state";
import { PacientePicker } from "./paciente-picker";
import { MedicoPicker } from "./medico-picker";
import { DrogaPicker } from "./droga-picker";
import { PresupuestoPanel } from "./presupuesto-panel";
import { AdvertenciasImportacion, PanelPersona, ResumenImportacion } from "./importacion-paneles";
import type { VistaPreviaImportacion } from "../domain/importacion-receta";
import { JURISDICCIONES_MATRICULA, JURISDICCION_MATRICULA_LABELS } from "@/modules/medicos/domain/medico";
import type { JurisdiccionMatricula } from "@/modules/medicos/domain/medico";
import { FORMAS_FARMACEUTICAS, MAX_DOMICILIO_PACIENTE, MODOS_EXPRESION, ORIGEN_RECETA_LABELS, esFormaCapsular, fechaPrescripcionMinima, ultimoDiaDelMes, validarItemsReceta } from "../domain/receta";
import { FORMA_FARMACEUTICA_LABELS, MODO_EXPRESION_LABELS } from "@/shared/labels/enum-labels";
import type { FormaFarmaceutica, ModoExpresion, OrigenReceta } from "../domain/receta";
import type { UnidadOpcion } from "../infrastructure/formulario-queries";
import type { ImportarRecetaWireInput } from "../application/importar-receta";
import { jornadaDe } from "@/shared/time/jornada";
import { DateInput } from "@/shared/ui/date-input";
import { errorFieldsOf } from "@/shared/ui/form-parts";
import { useFieldErrors } from "@/shared/ui/field-errors";
import { useFormSubmit } from "@/shared/ui/use-form-submit";
import { interpretarNumero } from "@/shared/decimal/numero-ingresado";

interface ComponenteState {
  id?: string;
  drogaId: string;
  drogaNombre: string;
  drogaAliasId?: string | null;
  sinonimo?: string | null;
  cantidad: string;
  unidadMedidaId: string;
  modoExpresion: ModoExpresion;
  /** CONCENTRACION only: denominator unit (e.g. mL in "5 mg/mL"); "" = %. */
  unidadReferenciaId?: string;
  unidadBaseId?: string;
  seDosificaEnUi?: boolean;
  drogaTexto?: string;
  sinMatch?: boolean;
  recordar?: boolean;
}

interface ItemState {
  id?: string;
  descripcion: string;
  formaFarmaceutica: FormaFarmaceutica;
  cantidadUnidades: string;
  fraccionDosisPorUnidad: string;
  cantidadTotal: string;
  unidadTotalId: string;
  observaciones: string;
  posologia: string;
  duracionTratamientoDias: string;
  componentes: ComponenteState[];
  /** UI only: prevents duration auto-fill from overwriting user-entered cantidad. */
  cantidadUnidadesEditada?: boolean;
}

const UNIDAD_POR_FORMA: Partial<Record<FormaFarmaceutica, string>> = {
  CAPSULA: "cápsulas",
  COMPRIMIDO: "comprimidos",
  OVULO: "óvulos",
  SUPOSITORIO: "supositorios",
};

function nuevoComponente(defaultUnidadMedidaId = ""): ComponenteState {
  return { drogaId: "", drogaNombre: "", cantidad: "", unidadMedidaId: defaultUnidadMedidaId, modoExpresion: "POR_DOSIS" };
}

function nuevoItem(defaultUnidadMedidaId = ""): ItemState {
  return {
    descripcion: "",
    formaFarmaceutica: "CAPSULA",
    cantidadUnidades: "1",
    fraccionDosisPorUnidad: "1",
    cantidadTotal: "",
    unidadTotalId: "",
    observaciones: "",
    posologia: "",
    duracionTratamientoDias: "",
    componentes: [nuevoComponente(defaultUnidadMedidaId)],
  };
}

function SubmitButton({ label, pending, sinGuardar = false, compacto = false, sinCambios = false }: { label: string; pending: boolean; sinGuardar?: boolean; compacto?: boolean; sinCambios?: boolean }) {
  return (
    <button type="submit" disabled={pending || sinCambios} title={sinCambios ? "No hay cambios para guardar." : undefined} className={compacto ? "btn btn-primary" : "btn btn-primary w-full"}>
      {pending ? <span className="spinner border-white/40 border-t-white" aria-hidden /> : <Save className="size-4" aria-hidden />}
      {pending ? "Guardando…" : label}
      {!pending && sinGuardar ? (
        <>
          <TriangleAlert className="size-4 text-amber-300" aria-hidden />
          <span className="sr-only">(cambios sin guardar)</span>
        </>
      ) : null}
    </button>
  );
}

const FRACCIONES_DOSIS = [
  { valor: "1", etiqueta: "Dosis entera" },
  { valor: "0.5", etiqueta: "Media dosis (1/2)" },
  { valor: "0.333333", etiqueta: "Un tercio de dosis (1/3)" },
  { valor: "0.25", etiqueta: "Un cuarto de dosis (1/4)" },
] as const;

/** Matches stored fraction strings (e.g. "0.50") to option values. */
function opcionFraccion(valor: string): string {
  return FRACCIONES_DOSIS.find((f) => Number(f.valor) === Number(valor))?.valor ?? valor;
}

/** Semisolid and powder formas are prepared by mass; other non-capsular formas by volume. */
const FORMAS_EN_GRAMOS: ReadonlySet<FormaFarmaceutica> = new Set(["CREMA", "GEL", "UNGUENTO", "POLVO"]);

interface UnidadesTotalPorDefecto {
  gramoId: string;
  mililitroId: string;
}

function unidadTotalPorDefecto(forma: FormaFarmaceutica, defaults: UnidadesTotalPorDefecto): string {
  if (esFormaCapsular(forma)) return "";
  return FORMAS_EN_GRAMOS.has(forma) ? defaults.gramoId : defaults.mililitroId;
}

/** Clears forma-specific fields when switching; preserves user-chosen total unit. */
function cambioDeForma(item: ItemState, formaFarmaceutica: FormaFarmaceutica, defaults: UnidadesTotalPorDefecto): Partial<ItemState> {
  if (esFormaCapsular(formaFarmaceutica)) return { formaFarmaceutica, cantidadTotal: "", unidadTotalId: "" };
  const elegidaPorUsuario = item.unidadTotalId !== "" && item.unidadTotalId !== unidadTotalPorDefecto(item.formaFarmaceutica, defaults);
  return {
    formaFarmaceutica,
    fraccionDosisPorUnidad: "1",
    unidadTotalId: elegidaPorUsuario ? item.unidadTotalId : unidadTotalPorDefecto(formaFarmaceutica, defaults),
  };
}

function FormSection({ title, description, children, id }: { title: string; description?: string; children: ReactNode; id: string }) {
  return (
    <section aria-labelledby={id} className="panel">
      <div className="panel-header">
        <h2 id={id}>{title}</h2>
        {description ? <p>{description}</p> : null}
      </div>
      <div className="panel-body">{children}</div>
    </section>
  );
}

function itemParaEnvio(it: ItemState) {
  return {
    id: it.id,
    descripcion: it.descripcion.trim().length > 0 ? it.descripcion.trim() : null,
    formaFarmaceutica: it.formaFarmaceutica,
    cantidadUnidades: Number.parseInt(it.cantidadUnidades, 10),
    fraccionDosisPorUnidad: it.fraccionDosisPorUnidad.trim() || "1",
    cantidadTotal: it.cantidadTotal.trim().length > 0 ? it.cantidadTotal.trim() : null,
    unidadTotalId: it.unidadTotalId.trim().length > 0 ? it.unidadTotalId.trim() : null,
    observaciones: it.observaciones.trim().length > 0 ? it.observaciones.trim() : null,
    posologia: it.posologia.trim().length > 0 ? it.posologia.trim() : null,
    duracionTratamientoDias: it.duracionTratamientoDias.trim().length > 0 ? Number(it.duracionTratamientoDias.trim()) : null,
    componentes: it.componentes.map((c) => ({
      drogaId: c.drogaId,
      drogaAliasId: c.drogaAliasId ?? null,
      cantidad: c.cantidad.trim().length > 0 ? c.cantidad.trim() : null,
      unidadMedidaId: c.unidadMedidaId,
      modoExpresion: c.modoExpresion,
      unidadReferenciaId: c.modoExpresion === "CONCENTRACION" && c.unidadReferenciaId ? c.unidadReferenciaId : null,
    })),
  };
}

export type ItemRecetaBorrador = ReturnType<typeof itemParaEnvio>;

/** Normalizes es-AR decimals before client `validarItemsReceta` (which uses `new Decimal` and rejects commas). */
function itemsConNumerosCanonicos(items: ItemRecetaBorrador[]): ItemRecetaBorrador[] {
  const leer = (texto: string | null, donde: string): string | null => {
    if (texto === null) return null;
    const numero = interpretarNumero(texto);
    if (!numero.ok) throw new Error(`${donde}: ${numero.mensaje}`);
    return numero.valor;
  };
  return items.map((it, i) => ({
    ...it,
    cantidadTotal: leer(it.cantidadTotal, `Ítem ${i + 1}, cantidad total`),
    componentes: it.componentes.map((c, j) => ({ ...c, cantidad: leer(c.cantidad, `Ítem ${i + 1}, componente ${j + 1}`) })),
  }));
}

export interface BorradorReceta {
  items: ItemRecetaBorrador[];
  sinGuardar: boolean;
  itemsModificados: string[];
}

function compararBorrador(itemsJson: string, guardadosJson: string): BorradorReceta {
  const items = JSON.parse(itemsJson) as ItemRecetaBorrador[];
  const guardados = JSON.parse(guardadosJson) as ItemRecetaBorrador[];
  const borradorPorId = new Map(items.flatMap((item) => (item.id ? [[item.id, JSON.stringify(item)] as const] : [])));
  return {
    items,
    sinGuardar: itemsJson !== guardadosJson,
    itemsModificados: guardados.flatMap((guardado) => (guardado.id && borradorPorId.get(guardado.id) !== JSON.stringify(guardado) ? [guardado.id] : [])),
  };
}

function fechaVisible(iso: string): string {
  const [y, m, d] = iso.split("-");
  return y && m && d ? `${d}/${m}/${y}` : "";
}

export interface RecetaFormInicial {
  pacienteId: string;
  pacienteLabel: string;
  medicoId: string;
  medicoLabel: string;
  fechaPrescripcion: string;
  fechaValidaDesde: string;
  origen: OrigenReceta;
  diagnosticoCodigo: string;
  diagnosticoDescripcion: string;
  domicilioPaciente: string;
  domicilioEntrega: string;
  pagada: boolean;
  items: ItemState[];
}

function magnitudDe(unidadId: string, unidades: readonly UnidadOpcion[]): string | undefined {
  return unidades.find((u) => u.id === unidadId)?.tipoMagnitud;
}

/** Defaults concentration "por" unit to the total's unit (V11 requires same magnitude), else mL. */
function referenciaPorDefecto(unidadTotalId: string, unidades: readonly UnidadOpcion[], mililitroId: string): string {
  const magnitud = magnitudDe(unidadTotalId, unidades);
  return magnitud === "MASA" || magnitud === "VOLUMEN" ? unidadTotalId : mililitroId;
}

function referenciasSegunTotal(componentes: ComponenteState[], unidadTotalId: string, unidades: readonly UnidadOpcion[]): ComponenteState[] {
  const magnitud = magnitudDe(unidadTotalId, unidades);
  if (magnitud !== "MASA" && magnitud !== "VOLUMEN") return componentes;
  return componentes.map((c) =>
    c.modoExpresion === "CONCENTRACION" && c.unidadReferenciaId && magnitudDe(c.unidadReferenciaId, unidades) !== magnitud ? { ...c, unidadReferenciaId: unidadTotalId } : c,
  );
}

/** UI sentinel for "% del total" (not a unit id, never submitted). */
const PORCENTAJE = "%";

/** `%` concentrations use the droga's base unit, not a user-chosen unit. */
function esPorcentaje(c: Pick<ComponenteState, "modoExpresion" | "unidadReferenciaId">): boolean {
  return c.modoExpresion === "CONCENTRACION" && !c.unidadReferenciaId;
}

function unidadDePorcentaje(c: ComponenteState): Partial<ComponenteState> {
  return esPorcentaje(c) && c.unidadBaseId ? { unidadMedidaId: c.unidadBaseId } : {};
}

function OpcionesUnidad({ unidades }: { unidades: UnidadOpcion[] }) {
  return unidades.map((u) => (
    <option key={u.id} value={u.id}>
      {u.nombre} ({u.simbolo})
    </option>
  ));
}

export interface RecetaFormProps {
  mode: "crear" | "editar" | "importar";
  unidades: UnidadOpcion[];
  disabled: boolean;
  recetaId?: string;
  inicial?: RecetaFormInicial;
  vistaPrevia?: VistaPreviaImportacion;
  puedePresupuestar?: boolean;
  puedeVerCosto?: boolean;
  volverA?: string;
  encabezadoFijo?: boolean;
  onBorradorChange?: (borrador: BorradorReceta) => void;
}

function itemsDesdeVistaPrevia(vista: VistaPreviaImportacion, defaults: UnidadesTotalPorDefecto): ItemState[] {
  return vista.borrador.items.map((item, itemIdx) => ({
    descripcion: "",
    formaFarmaceutica: item.formaFarmaceutica ?? "COMPRIMIDO",
    cantidadUnidades: item.cantidadUnidades !== null ? String(item.cantidadUnidades) : "",
    fraccionDosisPorUnidad: item.fraccionDosisPorUnidad,
    cantidadTotal: "",
    unidadTotalId: unidadTotalPorDefecto(item.formaFarmaceutica ?? "COMPRIMIDO", defaults),
    observaciones: "",
    posologia: item.posologia ?? "",
    duracionTratamientoDias: item.duracionTratamientoDias !== null ? String(item.duracionTratamientoDias) : "",
    componentes: item.componentes.map((c, compIdx) => {
      const match = vista.componentes[itemIdx]?.[compIdx];
      return {
        drogaId: match?.drogaId ?? "",
        drogaNombre: match?.drogaNombre ?? "",
        drogaAliasId: match?.drogaAliasId ?? null,
        sinonimo: match?.sinonimo ?? null,
        cantidad: c.cantidad,
        unidadMedidaId: match?.unidadMedidaId ?? "",
        modoExpresion: c.modoExpresion,
        seDosificaEnUi: match?.seDosificaEnUi ?? false,
        drogaTexto: c.drogaTexto,
        sinMatch: !match?.drogaId,
        recordar: false,
      };
    }),
  }));
}

/** Maps `null` to `undefined` because JSON.stringify drops `undefined` for optional schema fields. */
function opcional(valor: string | null | undefined): string | undefined {
  return valor ?? undefined;
}

/** Permissions exercised on submit (includes `fichas.generar` for post-commit auto-generation), used by `conOperador`. */
const ACCIONES_POR_MODO = {
  crear: ["recetas.crear", "fichas.generar"],
  importar: ["recetas.crear", "fichas.generar"],
  editar: ["recetas.editar", "fichas.generar"],
} as const;

export function RecetaForm({ mode, unidades, disabled, recetaId, inicial, vistaPrevia, puedePresupuestar = false, puedeVerCosto = false, volverA, encabezadoFijo = false, onBorradorChange }: RecetaFormProps) {
  const importacion = mode === "importar" ? (vistaPrevia ?? null) : null;
  const action = mode === "crear" ? crearRecetaAction : mode === "editar" ? editarRecetaAction : importarRecetaAction;
  const [state, formAction, isPending] = useActionState(action, IDLE_STATE);
  const { onSubmit } = useFormSubmit(formAction, { estado: state, accion: ACCIONES_POR_MODO[mode] });
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();

  // Idempotency key (openspec/specs/alta-receta-idempotente/spec.md): kept across retries, renewed on success.
  const [envio, setEnvio] = useState(() => ({ id: crypto.randomUUID(), estado: state }));
  if (envio.estado !== state) {
    setEnvio({ id: state.status === "success" ? crypto.randomUUID() : envio.id, estado: state });
  }
  const envioId = envio.id;
  const [pacienteId, setPacienteId] = useState(inicial?.pacienteId ?? "");
  const [pacienteLabel, setPacienteLabel] = useState(inicial?.pacienteLabel ?? "");
  const [medicoId, setMedicoId] = useState(inicial?.medicoId ?? "");
  const [medicoLabel, setMedicoLabel] = useState(inicial?.medicoLabel ?? "");
  const borrador = importacion?.borrador ?? null;
  const [fechaPrescripcion, setFechaPrescripcion] = useState(borrador?.fechaPrescripcion ?? inicial?.fechaPrescripcion ?? "");
  // When switched off, `fechaValidaDesde` is omitted so validity falls back to `fechaPrescripcion`.
  const [conValidaDesde, setConValidaDesde] = useState(!!inicial?.fechaValidaDesde);
  const [fechaValidaDesde, setFechaValidaDesde] = useState(inicial?.fechaValidaDesde ?? "");
  const fechaValidaDesdeId = useId();
  const [diagnosticoCodigo, setDiagnosticoCodigo] = useState(borrador?.diagnosticoCodigo ?? inicial?.diagnosticoCodigo ?? "");
  const [diagnosticoDescripcion, setDiagnosticoDescripcion] = useState(borrador?.diagnosticoDescripcion ?? inicial?.diagnosticoDescripcion ?? "");
  const [domicilioPaciente, setDomicilioPaciente] = useState(borrador?.domicilioPaciente ?? importacion?.paciente.existente?.domicilio ?? inicial?.domicilioPaciente ?? "");
  const [domicilioEntrega, setDomicilioEntrega] = useState(importacion?.paciente.existente?.domicilioEntrega ?? inicial?.domicilioEntrega ?? "");
  const pacienteElegidoRef = useRef<string | null>(null);
  const [pagada, setPagada] = useState(inicial?.pagada ?? false);
  const origen: OrigenReceta = importacion ? "DIGITAL_PDF" : (inicial?.origen ?? "PRESENCIAL");
  const unidadMgId = unidades.find((u) => u.simbolo.toLowerCase() === "mg")?.id ?? "";
  const unidadesTotal: UnidadesTotalPorDefecto = {
    gramoId: unidades.find((u) => u.simbolo.toLowerCase() === "g")?.id ?? "",
    mililitroId: unidades.find((u) => u.simbolo.toLowerCase() === "ml")?.id ?? "",
  };
  const [items, setItems] = useState<ItemState[]>(() => (importacion ? itemsDesdeVistaPrevia(importacion, unidadesTotal) : (inicial?.items ?? [nuevoItem(unidadMgId)])));
  const [pacienteNuevo, setPacienteNuevo] = useState(() => ({
    nombre: borrador?.paciente.nombre?.nombre ?? "",
    apellido: borrador?.paciente.nombre?.apellido ?? "",
    confirmado: !(borrador?.paciente.nombre?.requiereConfirmacion ?? false),
    telefono: "",
    // Document brings no DNI: reading proceeds, but a new paciente requires one (openspec/specs/dni-obligatorio/spec.md).
    dni: "",
  }));
  const [medicoNuevo, setMedicoNuevo] = useState(() => ({
    nombre: borrador?.medico.nombre?.nombre ?? "",
    apellido: borrador?.medico.nombre?.apellido ?? "",
    confirmado: !(borrador?.medico.nombre?.requiereConfirmacion ?? false),
    matricula: borrador?.medico.matricula ?? "",
    matriculaJurisdiccion: (borrador?.medico.matriculaJurisdiccion ?? "PROVINCIAL") as JurisdiccionMatricula,
  }));
  const [clientError, setClientError] = useState<string | null>(null);
  // "Deshacer cambios" also dismisses the last server error.
  const [errorDescartado, setErrorDescartado] = useState<RecetaActionState | null>(null);
  const encabezadoOculto = mode === "editar" && encabezadoFijo;

  const fechaId = useId();
  const personaIdBase = useId();
  const diagnosticoCodigoId = useId();
  const diagnosticoDescripcionId = useId();
  const domicilioPacienteId = useId();
  const domicilioEntregaId = useId();

  useEffect(() => {
    if (state.status === "success" && state.id) {
      router.push(state.redirigirA ?? `/recetas/${state.id}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  useFieldErrors(formRef, errorFieldsOf(state));

  const itemsJson = JSON.stringify(items.map(itemParaEnvio));
  const guardadosJson = useMemo(() => (mode === "editar" && inicial ? JSON.stringify(inicial.items.map(itemParaEnvio)) : null), [mode, inicial]);
  const itemsSinGuardar = guardadosJson !== null && itemsJson !== guardadosJson;
  const encabezadoSinGuardar =
    guardadosJson !== null &&
    !!inicial &&
    (pacienteId !== inicial.pacienteId || medicoId !== inicial.medicoId || fechaPrescripcion !== inicial.fechaPrescripcion || diagnosticoCodigo !== inicial.diagnosticoCodigo || diagnosticoDescripcion !== inicial.diagnosticoDescripcion || domicilioPaciente !== inicial.domicilioPaciente || domicilioEntrega !== inicial.domicilioEntrega || pagada !== inicial.pagada || (conValidaDesde ? fechaValidaDesde : "") !== inicial.fechaValidaDesde);

  // Read callback via ref so parent re-renders do not re-trigger the effect.
  const onBorradorChangeRef = useRef(onBorradorChange);
  useEffect(() => {
    onBorradorChangeRef.current = onBorradorChange;
  });
  useEffect(() => {
    if (guardadosJson !== null) onBorradorChangeRef.current?.(compararBorrador(itemsJson, guardadosJson));
  }, [itemsJson, guardadosJson]);

  function actualizarItem(idx: number, patch: Partial<ItemState>) {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  }

  function actualizarComponente(itemIdx: number, compIdx: number, patch: Partial<ComponenteState>) {
    setItems((prev) => prev.map((it, i) => (i === itemIdx ? { ...it, componentes: it.componentes.map((c, j) => (j === compIdx ? { ...c, ...patch } : c)) } : it)));
  }

  function agregarItem() {
    setItems((prev) => [...prev, nuevoItem(unidadMgId)]);
  }

  function quitarItem(idx: number) {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  }

  function agregarComponente(itemIdx: number) {
    setItems((prev) => prev.map((it, i) => (i === itemIdx ? { ...it, componentes: [...it.componentes, nuevoComponente(unidadMgId)] } : it)));
  }

  function quitarComponente(itemIdx: number, compIdx: number) {
    setItems((prev) => prev.map((it, i) => (i === itemIdx ? { ...it, componentes: it.componentes.filter((_, j) => j !== compIdx) } : it)));
  }

  function itemsParaEnvio() {
    return items.map(itemParaEnvio);
  }

  function restablecer() {
    if (!inicial) return;
    setItems(inicial.items);
    setPacienteId(inicial.pacienteId);
    setPacienteLabel(inicial.pacienteLabel);
    setMedicoId(inicial.medicoId);
    setMedicoLabel(inicial.medicoLabel);
    setPagada(inicial.pagada);
    setFechaPrescripcion(inicial.fechaPrescripcion);
    setConValidaDesde(!!inicial.fechaValidaDesde);
    setFechaValidaDesde(inicial.fechaValidaDesde);
    setDiagnosticoCodigo(inicial.diagnosticoCodigo);
    setDiagnosticoDescripcion(inicial.diagnosticoDescripcion);
    setDomicilioPaciente(inicial.domicilioPaciente);
    setDomicilioEntrega(inicial.domicilioEntrega);
    setClientError(null);
    setErrorDescartado(state);
  }

  function payloadImportacion(): ImportarRecetaWireInput | null {
    if (!importacion) return null;
    const { paciente, medico } = importacion;
    const b = importacion.borrador;
    return {
      emisor: b.emisor,
      fuente: importacion.fuente,
      nroRecetaEmisor: b.nroRecetaEmisor,
      urlVerificacion: b.urlVerificacion,
      fechaPrescripcion,
      fechaValidaDesde: b.fechaValidaDesde,
      diagnosticoCodigo,
      diagnosticoDescripcion,
      domicilioPaciente,
      domicilioEntrega,
      // Only an unchanged document domicilio updates the cliente (openspec/specs/domicilios/spec.md).
      domicilioDelDocumento: !!b.domicilioPaciente && domicilioPaciente.trim() === b.domicilioPaciente.trim(),
      pagada,
      paciente: {
        existenteId: paciente.existente?.id ?? null,
        datos: {
          nombre: paciente.existente ? paciente.existente.nombre : pacienteNuevo.nombre,
          apellido: paciente.existente ? paciente.existente.apellido : pacienteNuevo.apellido,
          dni: opcional(b.paciente.dni) ?? (paciente.existente ? undefined : pacienteNuevo.dni.trim() || undefined),
          cuil: opcional(b.paciente.cuil),
          sexo: opcional(b.paciente.sexo),
          fechaNacimiento: opcional(b.paciente.fechaNacimiento),
          nroCredencial: opcional(b.paciente.nroCredencial),
          telefono: paciente.existente ? undefined : pacienteNuevo.telefono,
        },
      },
      medico: {
        existenteId: medico.existente?.id ?? null,
        datos: {
          nombre: medico.existente ? medico.existente.nombre : medicoNuevo.nombre,
          apellido: medico.existente ? medico.existente.apellido : medicoNuevo.apellido,
          matricula: medico.existente ? medico.existente.matricula : medicoNuevo.matricula,
          matriculaJurisdiccion: medicoNuevo.matriculaJurisdiccion,
          especialidad: opcional(b.medico.especialidad),
          telefono: opcional(b.medico.telefono),
          direccionRegistrada: opcional(b.medico.direccionRegistrada),
          email: opcional(b.medico.email),
        },
      },
      items: itemsParaEnvio(),
      equivalencias: items.flatMap((it, itemIdx) =>
        it.componentes.flatMap((c, compIdx) =>
          c.sinMatch && c.recordar && c.drogaId && c.drogaTexto ? [{ aliasTexto: c.drogaTexto, drogaId: c.drogaId, componentes: [{ item: itemIdx, componente: compIdx }] }] : [],
        ),
      ),
    };
  }

  function errorImportacion(): string | null {
    if (!importacion) return null;
    if (importacion.paciente.existente?.dadoDeBaja) return "El paciente está dado de baja: reactivalo antes de importar la receta.";
    if (!importacion.paciente.existente) {
      if (!pacienteNuevo.nombre.trim() || !pacienteNuevo.apellido.trim()) return "Completá el nombre y el apellido del paciente.";
      if (!pacienteNuevo.confirmado) return "Confirmá cómo se separan el nombre y el apellido del paciente.";
    }
    if (!importacion.medico.existente) {
      if (!medicoNuevo.nombre.trim() || !medicoNuevo.apellido.trim()) return "Completá el nombre y el apellido del médico.";
      if (!medicoNuevo.confirmado) return "Confirmá cómo se separan el nombre y el apellido del médico.";
      if (!medicoNuevo.matricula.trim()) return "Completá la matrícula del médico.";
    }
    if (!fechaPrescripcion) return "Completá la fecha de prescripción.";
    if (items.some((it) => it.componentes.some((c) => !c.drogaId || !c.unidadMedidaId))) return "Elegí la droga y la unidad de cada componente.";
    return null;
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    const errorImport = errorImportacion();
    if (errorImport) {
      e.preventDefault();
      setClientError(errorImport);
      return;
    }
    if (!importacion && (!pacienteId || !medicoId)) {
      e.preventDefault();
      setClientError("Elegí un paciente y un médico antes de guardar.");
      return;
    }
    try {
      validarItemsReceta(itemsConNumerosCanonicos(itemsParaEnvio()));
    } catch (err) {
      e.preventDefault();
      setClientError(err instanceof Error ? err.message : "La receta tiene errores.");
      return;
    }
    setClientError(null);
    onSubmit(e);
  }

  const pacienteResumen = importacion
    ? importacion.paciente.existente
      ? `${importacion.paciente.existente.nombre} ${importacion.paciente.existente.apellido}`
      : `${pacienteNuevo.nombre} ${pacienteNuevo.apellido}`.trim()
    : pacienteLabel;
  const medicoResumen = importacion
    ? importacion.medico.existente
      ? `${importacion.medico.existente.apellido}, ${importacion.medico.existente.nombre}`
      : [medicoNuevo.apellido, medicoNuevo.nombre].filter((parte) => parte.trim()).join(", ")
    : medicoLabel;
  const totalComponentes = items.reduce((sum, it) => sum + it.componentes.length, 0);
  const cancelarHref = mode !== "editar" ? "/recetas" : !volverA && recetaId ? `/recetas/${recetaId}` : null;
  // `editar` sends explicit "true"/"false" because an unchecked checkbox would omit the field (meaning "unchanged").
  const pagoPanel = { pagada, onChange: setPagada, disabled, name: mode === "crear" ? "pagada" : undefined };
  // PagoSwitch lives inside PresupuestoPanel when pricing is visible so it can show the total.
  const mostrarPrecio = puedePresupuestar || puedeVerCosto;
  const errorVisible = clientError ?? (state.status === "error" && state !== errorDescartado ? state.message : null);

  /** Prefills domicilios from picked cliente (latest pick wins on overlapping requests); typing here never mutates cliente. */
  function elegirPaciente(id: string, label: string) {
    const cambio = id !== pacienteId;
    setPacienteId(id);
    setPacienteLabel(label);
    if (!cambio || !id) return;
    pacienteElegidoRef.current = id;
    void domiciliosPacienteParaRecetaAction(id).then((domicilios) => {
      if (!domicilios || pacienteElegidoRef.current !== id) return;
      if (domicilios.domicilio) setDomicilioPaciente(domicilios.domicilio);
      if (domicilios.domicilioEntrega) setDomicilioEntrega(domicilios.domicilioEntrega);
    });
  }

  const campoDomicilioPaciente = (
    <div className="field">
      <label htmlFor={domicilioPacienteId} className="field-label">
        Domicilio receta
      </label>
      <input
        id={domicilioPacienteId}
        name="domicilioPaciente"
        value={domicilioPaciente}
        onChange={(e) => setDomicilioPaciente(e.target.value)}
        disabled={disabled}
        placeholder="Opcional"
        maxLength={MAX_DOMICILIO_PACIENTE}
        autoComplete="off"
        className="input w-full"
      />
    </div>
  );
  const campoDomicilioEntrega = (
    <div className="field">
      <label htmlFor={domicilioEntregaId} className="field-label">
        Domicilio de entrega <span className="font-normal text-zinc-500">(opcional)</span>
      </label>
      <input
        id={domicilioEntregaId}
        name="domicilioEntrega"
        value={domicilioEntrega}
        onChange={(e) => setDomicilioEntrega(e.target.value)}
        disabled={disabled}
        placeholder="Vacío = domicilio receta"
        maxLength={MAX_DOMICILIO_PACIENTE}
        autoComplete="off"
        className="input w-full"
      />
    </div>
  );

  return (
    <form ref={formRef} action={formAction} onSubmit={handleSubmit} noValidate className={encabezadoOculto ? "flex flex-col gap-6" : "split-layout"}>
      {mode === "editar" && recetaId ? <input type="hidden" name="id" value={recetaId} /> : null}
      {mode === "crear" ? <input type="hidden" name="envioId" value={envioId} /> : null}
      {mode === "editar" && volverA ? <input type="hidden" name="volverA" value={volverA} /> : null}
      {/* Omitted when `encabezadoOculto` (toma workspace) so the edit leaves payment unchanged. */}
      {mode === "editar" && !encabezadoOculto ? <input type="hidden" name="pagada" value={String(pagada)} /> : null}
      <input type="hidden" name="pacienteId" value={pacienteId} />
      <input type="hidden" name="medicoId" value={medicoId} />
      <input type="hidden" name="origen" value={origen} />
      <input type="hidden" name="itemsJson" value={itemsJson} />
      {importacion ? <input type="hidden" name="importacionJson" value={JSON.stringify(payloadImportacion())} /> : null}
      {mode === "editar" && inicial ? (
        <>
          <input type="hidden" name="versionPacienteId" value={inicial.pacienteId} />
          <input type="hidden" name="versionMedicoId" value={inicial.medicoId} />
          <input type="hidden" name="versionFechaPrescripcion" value={inicial.fechaPrescripcion} />
          <input type="hidden" name="versionFechaValidaDesde" value={inicial.fechaValidaDesde} />
          <input type="hidden" name="versionOrigen" value={inicial.origen} />
          <input type="hidden" name="versionDiagnosticoCodigo" value={inicial.diagnosticoCodigo} />
          <input type="hidden" name="versionDiagnosticoDescripcion" value={inicial.diagnosticoDescripcion} />
          <input type="hidden" name="versionDomicilioPaciente" value={inicial.domicilioPaciente} />
          <input type="hidden" name="versionDomicilioEntrega" value={inicial.domicilioEntrega} />
          <input type="hidden" name="itemsVersionJson" value={JSON.stringify(inicial.items.filter((i) => i.id).map((i) => i.id))} />
        </>
      ) : null}
      {encabezadoOculto ? (
        // Submitted unchanged when hidden; `version*` fields still guard against concurrent edits.
        <>
          <input type="hidden" name="fechaPrescripcion" value={fechaPrescripcion} />
          {conValidaDesde ? <input type="hidden" name="fechaValidaDesde" value={fechaValidaDesde} /> : null}
          <input type="hidden" name="diagnosticoCodigo" value={diagnosticoCodigo} />
          <input type="hidden" name="diagnosticoDescripcion" value={diagnosticoDescripcion} />
          <input type="hidden" name="domicilioPaciente" value={domicilioPaciente} />
          <input type="hidden" name="domicilioEntrega" value={domicilioEntrega} />
        </>
      ) : null}

      <div className="flex min-w-0 flex-col gap-6">
        {importacion ? (
          <>
            <ResumenImportacion vistaPrevia={importacion} />
            <AdvertenciasImportacion advertencias={importacion.advertencias} />
            <PanelPersona
              titulo="Paciente"
              existente={importacion.paciente.existente ? `${importacion.paciente.existente.nombre} ${importacion.paciente.existente.apellido}` : null}
              dadoDeBaja={importacion.paciente.existente?.dadoDeBaja}
              completar={importacion.paciente.completar}
              datos={[
                { etiqueta: "DNI", valor: importacion.borrador.paciente.dni },
                { etiqueta: "CUIL", valor: importacion.borrador.paciente.cuil },
                { etiqueta: "Sexo", valor: importacion.borrador.paciente.sexo },
                { etiqueta: "Nacimiento", valor: importacion.borrador.paciente.fechaNacimiento },
                { etiqueta: "Credencial", valor: importacion.borrador.paciente.nroCredencial },
              ]}
            >
              {importacion.paciente.existente ? null : (
                <>
                  <NombreAConfirmar
                    idBase={`${personaIdBase}-paciente`}
                    quien="paciente"
                    nombreCompleto={importacion.borrador.paciente.nombre?.nombreCompleto ?? null}
                    requiereConfirmacion={importacion.borrador.paciente.nombre?.requiereConfirmacion ?? false}
                    valor={pacienteNuevo}
                    onChange={(patch) => setPacienteNuevo((prev) => ({ ...prev, ...patch }))}
                  />
                  <div className="mt-3 grid gap-3 @sm:grid-cols-2">
                    {importacion.borrador.paciente.dni ? null : (
                      // Document brings no DNI: new paciente requires one (openspec/specs/dni-obligatorio/spec.md).
                      <div className="field">
                        <label htmlFor={`${personaIdBase}-paciente-dni`} className="field-label">
                          DNI
                        </label>
                        <input
                          id={`${personaIdBase}-paciente-dni`}
                          name="pacienteDni"
                          inputMode="numeric"
                          required
                          autoComplete="off"
                          value={pacienteNuevo.dni}
                          onChange={(e) => setPacienteNuevo((prev) => ({ ...prev, dni: e.target.value }))}
                          className="input font-mono"
                        />
                      </div>
                    )}
                    <div className="field">
                      <label htmlFor={`${personaIdBase}-paciente-telefono`} className="field-label">
                        Teléfono (opcional)
                      </label>
                      <input
                        id={`${personaIdBase}-paciente-telefono`}
                        type="tel"
                        autoComplete="off"
                        value={pacienteNuevo.telefono}
                        onChange={(e) => setPacienteNuevo((prev) => ({ ...prev, telefono: e.target.value }))}
                        className="input"
                      />
                    </div>
                  </div>
                </>
              )}
              <div className="mt-3 grid gap-3 @sm:grid-cols-2">
                {campoDomicilioPaciente}
                {campoDomicilioEntrega}
              </div>
            </PanelPersona>
            <PanelPersona
              titulo="Médico"
              existente={importacion.medico.existente ? `${importacion.medico.existente.nombre} ${importacion.medico.existente.apellido} (matrícula ${importacion.medico.existente.matricula})` : null}
              completar={importacion.medico.completar}
              datos={[
                { etiqueta: "Especialidad", valor: importacion.borrador.medico.especialidad },
                { etiqueta: "Teléfono", valor: importacion.borrador.medico.telefono },
                { etiqueta: "Dirección", valor: importacion.borrador.medico.direccionRegistrada },
                { etiqueta: "Email", valor: importacion.borrador.medico.email },
              ]}
            >
              {importacion.medico.existente ? null : (
                <>
                  <NombreAConfirmar
                    idBase={`${personaIdBase}-medico`}
                    quien="médico"
                    nombreCompleto={importacion.borrador.medico.nombre?.nombreCompleto ?? null}
                    requiereConfirmacion={importacion.borrador.medico.nombre?.requiereConfirmacion ?? false}
                    valor={medicoNuevo}
                    onChange={(patch) => setMedicoNuevo((prev) => ({ ...prev, ...patch }))}
                  />
                  <div className="mt-3 grid gap-3 @sm:grid-cols-2">
                    <div className="field">
                      <label htmlFor={`${personaIdBase}-medico-matricula`} className="field-label">
                        Matrícula
                      </label>
                      <input
                        id={`${personaIdBase}-medico-matricula`}
                        value={medicoNuevo.matricula}
                        readOnly={importacion.borrador.medico.matricula !== null}
                        onChange={(e) => setMedicoNuevo((prev) => ({ ...prev, matricula: e.target.value }))}
                        className="input"
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`${personaIdBase}-medico-jurisdiccion`} className="field-label">
                        Jurisdicción
                      </label>
                      <select
                        id={`${personaIdBase}-medico-jurisdiccion`}
                        value={medicoNuevo.matriculaJurisdiccion}
                        disabled={importacion.borrador.medico.matriculaJurisdiccion !== null}
                        onChange={(e) => setMedicoNuevo((prev) => ({ ...prev, matriculaJurisdiccion: e.target.value as JurisdiccionMatricula }))}
                        className="input"
                      >
                        {JURISDICCIONES_MATRICULA.map((j) => (
                          <option key={j} value={j}>
                            {JURISDICCION_MATRICULA_LABELS[j]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </>
              )}
            </PanelPersona>
          </>
        ) : encabezadoOculto ? null : (
          <FormSection id={`${personaIdBase}-personas`} title="Paciente y médico" description="Escribí para buscar. Si no existe, lo creás desde la misma lista.">
            <div className="@container">
            <div className="grid gap-5 @3xl:grid-cols-2">
              <PacientePicker
                selectedId={pacienteId}
                selectedLabel={pacienteLabel}
                onSelect={elegirPaciente}
                disabled={disabled}
              />
              <MedicoPicker
                selectedId={medicoId}
                selectedLabel={medicoLabel}
                onSelect={(id, label) => {
                  setMedicoId(id);
                  setMedicoLabel(label);
                }}
                disabled={disabled}
              />
              {pacienteId ? (
                <>
                  {campoDomicilioPaciente}
                  {campoDomicilioEntrega}
                </>
              ) : null}
            </div>
            </div>
          </FormSection>
        )}

        {encabezadoOculto ? null : (
          <FormSection id={`${personaIdBase}-datos`} title="Datos de la receta">
            {/* `@container` prevents the `auto` fecha track from collapsing the `fr` tracks in narrow split columns. */}
            <div className="@container">
            <div className="grid gap-4 @lg:grid-cols-2 @5xl:grid-cols-[auto_minmax(0,1fr)_8rem_minmax(0,2fr)]">
              <div className="flex flex-wrap items-end gap-4">
                <div className="field">
                  <label htmlFor={fechaId} className="field-label">
                    Fecha de prescripción
                  </label>
                  <DateInput
                    id={fechaId}
                    name="fechaPrescripcion"
                    required
                    disabled={disabled}
                    value={fechaPrescripcion}
                    onValueChange={setFechaPrescripcion}
                    min={mode === "editar" || conValidaDesde || importacion?.borrador.fechaValidaDesde ? undefined : fechaPrescripcionMinima(jornadaDe(new Date()))}
                    max={jornadaDe(new Date())}
                  />
                </div>
                {mode !== "importar" && conValidaDesde ? (
                  <div className="field">
                    <label htmlFor={fechaValidaDesdeId} className="field-label">
                      Válida desde
                    </label>
                    <DateInput
                      id={fechaValidaDesdeId}
                      name="fechaValidaDesde"
                      required
                      disabled={disabled}
                      value={fechaValidaDesde}
                      onValueChange={setFechaValidaDesde}
                      // Unchanged `fechaValidaDesde` on edit is not re-checked (bounded only by prescription); changed dates must be within 1 month back to end of current month.
                      min={mode === "editar" && fechaValidaDesde === inicial?.fechaValidaDesde ? fechaPrescripcion : [fechaPrescripcion, fechaPrescripcionMinima(jornadaDe(new Date()))].sort().at(-1)}
                      max={mode === "editar" && fechaValidaDesde === inicial?.fechaValidaDesde ? undefined : ultimoDiaDelMes(jornadaDe(new Date()))}
                    />
                  </div>
                ) : null}
                {mode !== "importar" ? (
                  <label className="toggle-switch max-w-64 text-[0.8125rem] leading-snug text-zinc-500" aria-label="La receta tiene una fecha de validez distinta de su fecha de prescripción">
                    <input type="checkbox" role="switch" checked={conValidaDesde} disabled={disabled} onChange={(e) => setConValidaDesde(e.target.checked)} />
                    {conValidaDesde ? null : "La receta tiene una fecha de validez distinta de su fecha de prescripción."}
                  </label>
                ) : null}
              </div>

              <div className="field">
                <span className="field-label">Origen</span>
                <p className="flex min-h-[2.375rem] items-center text-sm text-zinc-700">{ORIGEN_RECETA_LABELS[origen]}</p>
              </div>

              <div className="field">
                <label htmlFor={diagnosticoCodigoId} className="field-label">
                  CIE-10
                </label>
                <input
                  id={diagnosticoCodigoId}
                  name="diagnosticoCodigo"
                  value={diagnosticoCodigo}
                  onChange={(e) => setDiagnosticoCodigo(e.target.value)}
                  disabled={disabled}
                  placeholder="Ej.: E66.0"
                  maxLength={10}
                  aria-label="Diagnóstico (código CIE-10)"
                  className="input w-full font-mono"
                />
              </div>

              <div className="field">
                <label htmlFor={diagnosticoDescripcionId} className="field-label">
                  Diagnóstico
                </label>
                <input
                  id={diagnosticoDescripcionId}
                  name="diagnosticoDescripcion"
                  value={diagnosticoDescripcion}
                  onChange={(e) => setDiagnosticoDescripcion(e.target.value)}
                  disabled={disabled}
                  aria-label="Diagnóstico (descripción)"
                  className="input w-full"
                />
              </div>
            </div>
            </div>
          </FormSection>
        )}

        <section aria-labelledby="items-heading" className="flex flex-col gap-4">
          <div className="section-heading mb-0">
            <h2 id="items-heading" className="flex items-center gap-2">
              Ítems <span className="tab-count">{items.length}</span>
            </h2>
          </div>

          {items.map((item, itemIdx) => (
            <fieldset key={itemIdx} data-fila="receta-item" className="group-card" disabled={disabled}>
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
                {items.length > 1 ? (
                  <button type="button" onClick={() => quitarItem(itemIdx)} className="btn btn-danger-ghost btn-sm" aria-label={`Quitar ítem ${itemIdx + 1}`}>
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
                    <input id={`item-${itemIdx}-desc`} value={item.descripcion} onChange={(e) => actualizarItem(itemIdx, { descripcion: e.target.value })} placeholder="Opcional · Ej.: Crema hidratante" className="input" />
                  </div>

                  <div className="field">
                    <label htmlFor={`item-${itemIdx}-forma`} className="field-label">
                      Tipo de preparado
                    </label>
                    <select id={`item-${itemIdx}-forma`} value={item.formaFarmaceutica} onChange={(e) => {
                        const cambio = cambioDeForma(item, e.target.value as FormaFarmaceutica, unidadesTotal);
                        actualizarItem(itemIdx, cambio.unidadTotalId ? { ...cambio, componentes: referenciasSegunTotal(item.componentes, cambio.unidadTotalId, unidades) } : cambio);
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
                        actualizarItem(itemIdx, autocompletar ? { duracionTratamientoDias, cantidadUnidades: duracionTratamientoDias } : { duracionTratamientoDias });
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
                    <NumeroInput id={`item-${itemIdx}-cu`} inputMode="numeric" value={item.cantidadUnidades} onValueChange={(valor) => actualizarItem(itemIdx, { cantidadUnidades: valor, cantidadUnidadesEditada: true })} className="input" />
                  </div>

                  {esFormaCapsular(item.formaFarmaceutica) ? (
                    <div className="field">
                      <label htmlFor={`item-${itemIdx}-frac`} className="field-label">
                        Dosis por unidad
                      </label>
                      <select id={`item-${itemIdx}-frac`} value={opcionFraccion(item.fraccionDosisPorUnidad)} onChange={(e) => actualizarItem(itemIdx, { fraccionDosisPorUnidad: e.target.value })} className="input">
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
                        <NumeroInput id={`item-${itemIdx}-total`} value={item.cantidadTotal} onValueChange={(valor) => actualizarItem(itemIdx, { cantidadTotal: valor })} className="input w-28 flex-none" />
                        <label htmlFor={`item-${itemIdx}-unidad-total`} className="sr-only">
                          Unidad del total
                        </label>
                        <select id={`item-${itemIdx}-unidad-total`} value={item.unidadTotalId} onChange={(e) => actualizarItem(itemIdx, { unidadTotalId: e.target.value, componentes: referenciasSegunTotal(item.componentes, e.target.value, unidades) })} className="input min-w-0 flex-1">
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
                    <input id={`item-${itemIdx}-posologia`} value={item.posologia} onChange={(e) => actualizarItem(itemIdx, { posologia: e.target.value })} placeholder="Opcional · Ej.: 1 cada 12 horas" className="input" />
                  </div>

                  <div className="field @lg:col-span-2">
                    <label htmlFor={`item-${itemIdx}-obs`} className="field-label">
                      Observaciones
                    </label>
                    <input id={`item-${itemIdx}-obs`} value={item.observaciones} onChange={(e) => actualizarItem(itemIdx, { observaciones: e.target.value })} placeholder="Opcional" className="input" />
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
                              actualizarComponente(itemIdx, compIdx, {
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
                              actualizarComponente(itemIdx, compIdx, { modoExpresion, cantidad, ...patchUnidades });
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
                              onValueChange={(valor) => actualizarComponente(itemIdx, compIdx, { cantidad: valor })}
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
                                actualizarComponente(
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
                                onChange={(e) => actualizarComponente(itemIdx, compIdx, { unidadReferenciaId: e.target.value })}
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
                            <button type="button" aria-label={`Quitar componente ${compIdx + 1}`} onClick={() => quitarComponente(itemIdx, compIdx)} className="btn btn-danger-ghost btn-sm btn-icon">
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
                            onChange={(recordar) => actualizarComponente(itemIdx, compIdx, { recordar })}
                          />
                        ) : null}
                      </li>
                    ))}
                  </ol>

                  <button type="button" onClick={() => agregarYEnfocar(() => agregarComponente(itemIdx), () => filaDeLista(`receta-componente-${itemIdx}`))} className="btn btn-ghost btn-sm mt-2">
                    <Plus className="size-3.5" aria-hidden />
                    Agregar componente
                  </button>
                </div>
              </div>
            </fieldset>
          ))}

          <button type="button" onClick={() => agregarYEnfocar(agregarItem, () => filaDeLista("receta-item")?.querySelector('[data-fila^="receta-componente-"]'))} disabled={disabled} className="add-row-button">
            <Plus className="size-4" aria-hidden />
            Agregar ítem
          </button>
        </section>
      </div>

      {/* Toma workspace: compact bar below items (above fichas), shown only when there are unsaved changes or an error. */}
      {encabezadoOculto ? (
        itemsSinGuardar || errorVisible ? (
        <section aria-labelledby={`${personaIdBase}-resumen`} className="panel bg-zinc-50">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className="text-sm">
                <h2 id={`${personaIdBase}-resumen`} className="inline font-semibold text-zinc-900">
                  Resumen
                </h2>
                <span className="text-zinc-500 tabular-nums">
                  {" "}
                  · {items.length} {items.length === 1 ? "ítem" : "ítems"} ({totalComponentes} {totalComponentes === 1 ? "componente" : "componentes"})
                </span>
              </div>
              {itemsSinGuardar ? (
                <p className="flex items-start gap-1.5 text-xs text-zinc-500">
                  <TriangleAlert className="mt-px size-3.5 flex-none text-amber-600" aria-hidden />
                  <span>
                    <strong className="font-medium text-amber-700">Cambios no guardados.</strong> Al guardar, la ficha técnica de cada ítem se recalcula automáticamente.
                  </span>
                </p>
              ) : null}
            </div>
            <div className="flex flex-none items-center gap-2">
              {itemsSinGuardar ? (
                <button type="button" onClick={restablecer} disabled={isPending} className="btn btn-secondary">
                  <RotateCcw className="size-4" aria-hidden />
                  Deshacer cambios
                </button>
              ) : null}
              <SubmitButton label="Guardar cambios" pending={isPending} sinGuardar={itemsSinGuardar} sinCambios={!itemsSinGuardar} compacto />
            </div>
          </div>
          {errorVisible ? (
            <div className="px-5 pb-3">
              <div role="alert" className="alert alert-danger">
                <AlertCircle aria-hidden />
                <p>{errorVisible}</p>
              </div>
            </div>
          ) : null}
        </section>
        ) : null
      ) : (
        <aside className="split-aside flex flex-col gap-4" aria-label="Resumen y guardado">
          {mostrarPrecio ? (
            <PresupuestoPanel
              items={itemsParaEnvio()}
              pago={pagoPanel}
              cotizacion={puedePresupuestar ? { paciente: pacienteResumen, medico: medicoResumen } : undefined}
              puedeVerPrecio={puedePresupuestar}
              puedeVerCosto={puedeVerCosto}
            />
          ) : null}

          <div className="panel">
            <div className="panel-header">
              <h2>Resumen</h2>
            </div>
            <div className="panel-body flex flex-col gap-4">
              <dl className="summary-dl">
                <>
                  <dt>Paciente</dt>
                  <dd data-empty={!pacienteResumen || undefined} title={pacienteResumen || undefined}>
                    {pacienteResumen || "Sin elegir"}
                  </dd>
                  <dt>Médico</dt>
                  <dd data-empty={!medicoResumen || undefined} title={medicoResumen || undefined}>
                    {medicoResumen || "Sin elegir"}
                  </dd>
                  <dt>Prescripción</dt>
                  <dd data-empty={!fechaPrescripcion || undefined} className="tabular-nums">
                    {fechaVisible(fechaPrescripcion) || "Sin fecha"}
                  </dd>
                  <dt>Origen</dt>
                  <dd>{ORIGEN_RECETA_LABELS[origen]}</dd>
                </>
                <dt>Ítems</dt>
                <dd className="tabular-nums">
                  {items.length} ({totalComponentes} {totalComponentes === 1 ? "componente" : "componentes"})
                </dd>
              </dl>

              {!mostrarPrecio ? (
                <label className="toggle-switch font-medium text-zinc-900">
                  <input type="checkbox" role="switch" name={pagoPanel.name} checked={pagada} disabled={disabled} onChange={(e) => setPagada(e.target.checked)} />
                  {pagada ? "Pagada" : "Marcar como pagada"}
                </label>
              ) : null}

              {errorVisible ? (
                <div role="alert" className="alert alert-danger">
                  <AlertCircle aria-hidden />
                  <p>{errorVisible}</p>
                </div>
              ) : null}

              <div className="flex flex-col gap-2">
                <SubmitButton label={mode === "crear" ? "Crear receta" : mode === "editar" ? "Guardar cambios" : "Registrar receta"} pending={isPending} sinGuardar={itemsSinGuardar || encabezadoSinGuardar} />
                {itemsSinGuardar || encabezadoSinGuardar ? (
                  <button type="button" onClick={restablecer} disabled={isPending} className="btn btn-secondary w-full">
                    <RotateCcw className="size-4" aria-hidden />
                    Deshacer cambios
                  </button>
                ) : null}
                {cancelarHref ? (
                  <Link href={cancelarHref} className="btn btn-ghost w-full">
                    Cancelar
                  </Link>
                ) : null}
              </div>
            </div>
          </div>
        </aside>
      )}
    </form>
  );
}

interface NombreAConfirmarProps {
  idBase: string;
  quien: "paciente" | "médico";
  nombreCompleto: string | null;
  requiereConfirmacion: boolean;
  valor: { nombre: string; apellido: string; confirmado: boolean };
  onChange: (patch: Partial<{ nombre: string; apellido: string; confirmado: boolean }>) => void;
}

/** For 3+ word names the split is a guess (spec "Separación de nombres"); explicit checkbox unlocks submit. */
function NombreAConfirmar({ idBase, quien, nombreCompleto, requiereConfirmacion, valor, onChange }: NombreAConfirmarProps) {
  return (
    <div className="flex flex-col gap-3">
      {nombreCompleto ? (
        <p className="text-sm text-zinc-700">
          En la receta: <strong className="text-zinc-900">{nombreCompleto}</strong>
        </p>
      ) : null}
      <div className="grid gap-3 @sm:grid-cols-2">
        <div className="field">
          <label htmlFor={`${idBase}-nombre`} className="field-label">
            Nombre
          </label>
          <input id={`${idBase}-nombre`} value={valor.nombre} onChange={(e) => onChange({ nombre: e.target.value })} className="input" />
        </div>
        <div className="field">
          <label htmlFor={`${idBase}-apellido`} className="field-label">
            Apellido
          </label>
          <input id={`${idBase}-apellido`} value={valor.apellido} onChange={(e) => onChange({ apellido: e.target.value })} className="input" />
        </div>
      </div>
      {requiereConfirmacion ? (
        <label className="toggle-switch font-medium text-zinc-900">
          <input type="checkbox" role="switch" checked={valor.confirmado} onChange={(e) => onChange({ confirmado: e.target.checked })} />
          Confirmo el nombre y el apellido del {quien}
        </label>
      ) : null}
    </div>
  );
}
