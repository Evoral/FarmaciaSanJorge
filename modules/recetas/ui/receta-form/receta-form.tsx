"use client";

/**
 * Crear/editar/importar receta form (openspec/specs/importacion-receta-pdf/spec.md).
 * Client-side checks mirror domain/receta.ts for instant feedback; the server command remains authoritative.
 */
import { useActionState, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, Plus, RotateCcw, TriangleAlert } from "lucide-react";
import { agregarYEnfocar, filaDeLista } from "@/shared/ui/enfocar-al-agregar";
import { crearRecetaAction, domiciliosPacienteParaRecetaAction, editarRecetaAction, importarRecetaAction } from "../actions";
import { IDLE_STATE } from "../action-state";
import type { RecetaActionState } from "../action-state";
import { PresupuestoPanel } from "../presupuesto-panel";
import type { VistaPreviaImportacion } from "../../domain/importacion-receta";
import type { JurisdiccionMatricula } from "@/modules/medicos/domain/medico";
import { ORIGEN_RECETA_LABELS, validarItemsReceta } from "../../domain/receta";
import type { OrigenReceta } from "../../domain/receta";
import type { UnidadOpcion } from "../../infrastructure/formulario-queries";
import type { ImportarRecetaWireInput } from "../../application/importar-receta";
import { errorFieldsOf } from "@/shared/ui/form-parts";
import { useFieldErrors } from "@/shared/ui/field-errors";
import { useFormSubmit } from "@/shared/ui/use-form-submit";
import { SubmitButton } from "./campos";
import { PanelesImportacion, SeccionDatosReceta, SeccionPacienteMedico } from "./encabezado";
import { ItemReceta } from "./item-receta";
import {
  compararBorrador,
  fechaVisible,
  itemParaEnvio,
  itemsConNumerosCanonicos,
  itemsDesdeVistaPrevia,
  nuevoComponente,
  nuevoItem,
  opcional,
} from "./receta-form-estado";
import type { BorradorReceta, ComponenteState, ItemState, UnidadesTotalPorDefecto } from "./receta-form-estado";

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
          <PanelesImportacion
            importacion={importacion}
            personaIdBase={personaIdBase}
            pacienteNuevo={pacienteNuevo}
            onPacienteNuevoChange={(patch) => setPacienteNuevo((prev) => ({ ...prev, ...patch }))}
            medicoNuevo={medicoNuevo}
            onMedicoNuevoChange={(patch) => setMedicoNuevo((prev) => ({ ...prev, ...patch }))}
            disabled={disabled}
            domicilioPacienteId={domicilioPacienteId}
            domicilioPaciente={domicilioPaciente}
            onDomicilioPacienteChange={setDomicilioPaciente}
            domicilioEntregaId={domicilioEntregaId}
            domicilioEntrega={domicilioEntrega}
            onDomicilioEntregaChange={setDomicilioEntrega}
          />
        ) : encabezadoOculto ? null : (
          <SeccionPacienteMedico
            personaIdBase={personaIdBase}
            disabled={disabled}
            pacienteId={pacienteId}
            pacienteLabel={pacienteLabel}
            onElegirPaciente={elegirPaciente}
            medicoId={medicoId}
            medicoLabel={medicoLabel}
            onElegirMedico={(id, label) => {
              setMedicoId(id);
              setMedicoLabel(label);
            }}
            domicilioPacienteId={domicilioPacienteId}
            domicilioPaciente={domicilioPaciente}
            onDomicilioPacienteChange={setDomicilioPaciente}
            domicilioEntregaId={domicilioEntregaId}
            domicilioEntrega={domicilioEntrega}
            onDomicilioEntregaChange={setDomicilioEntrega}
          />
        )}

        {encabezadoOculto ? null : (
          <SeccionDatosReceta
            mode={mode}
            disabled={disabled}
            origen={origen}
            personaIdBase={personaIdBase}
            fechaId={fechaId}
            fechaPrescripcion={fechaPrescripcion}
            onFechaPrescripcionChange={setFechaPrescripcion}
            conValidaDesde={conValidaDesde}
            onConValidaDesdeChange={setConValidaDesde}
            fechaValidaDesdeId={fechaValidaDesdeId}
            fechaValidaDesde={fechaValidaDesde}
            onFechaValidaDesdeChange={setFechaValidaDesde}
            inicialFechaValidaDesde={inicial?.fechaValidaDesde}
            importacionFechaValidaDesde={importacion?.borrador.fechaValidaDesde}
            diagnosticoCodigoId={diagnosticoCodigoId}
            diagnosticoCodigo={diagnosticoCodigo}
            onDiagnosticoCodigoChange={setDiagnosticoCodigo}
            diagnosticoDescripcionId={diagnosticoDescripcionId}
            diagnosticoDescripcion={diagnosticoDescripcion}
            onDiagnosticoDescripcionChange={setDiagnosticoDescripcion}
          />
        )}

        <section aria-labelledby="items-heading" className="flex flex-col gap-4">
          <div className="section-heading mb-0">
            <h2 id="items-heading" className="flex items-center gap-2">
              Ítems <span className="tab-count">{items.length}</span>
            </h2>
          </div>

          {items.map((item, itemIdx) => (
            <ItemReceta
              key={itemIdx}
              item={item}
              itemIdx={itemIdx}
              totalItems={items.length}
              mode={mode}
              importacion={!!importacion}
              disabled={disabled}
              unidades={unidades}
              unidadMgId={unidadMgId}
              unidadesTotal={unidadesTotal}
              onActualizarItem={actualizarItem}
              onQuitarItem={quitarItem}
              onActualizarComponente={actualizarComponente}
              onAgregarComponente={agregarComponente}
              onQuitarComponente={quitarComponente}
            />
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
