"use client";

import { PacientePicker } from "../paciente-picker";
import { MedicoPicker } from "../medico-picker";
import { AdvertenciasImportacion, PanelPersona, ResumenImportacion } from "../importacion-paneles";
import type { VistaPreviaImportacion } from "../../domain/importacion-receta";
import { JURISDICCIONES_MATRICULA, JURISDICCION_MATRICULA_LABELS } from "@/modules/medicos/domain/medico";
import type { JurisdiccionMatricula } from "@/modules/medicos/domain/medico";
import { MAX_DOMICILIO_PACIENTE, ORIGEN_RECETA_LABELS, fechaPrescripcionMinima, ultimoDiaDelMes } from "../../domain/receta";
import type { OrigenReceta } from "../../domain/receta";
import { jornadaDe } from "@/shared/time/jornada";
import { DateInput } from "@/shared/ui/date-input";
import { FormSection } from "./campos";

interface CamposDomicilioProps {
  disabled: boolean;
  domicilioPacienteId: string;
  domicilioPaciente: string;
  onDomicilioPacienteChange: (value: string) => void;
  domicilioEntregaId: string;
  domicilioEntrega: string;
  onDomicilioEntregaChange: (value: string) => void;
}

function CamposDomicilio({
  disabled,
  domicilioPacienteId,
  domicilioPaciente,
  onDomicilioPacienteChange,
  domicilioEntregaId,
  domicilioEntrega,
  onDomicilioEntregaChange,
}: CamposDomicilioProps) {
  return (
    <>
      <div className="field">
        <label htmlFor={domicilioPacienteId} className="field-label">
          Domicilio receta
        </label>
        <input
          id={domicilioPacienteId}
          name="domicilioPaciente"
          value={domicilioPaciente}
          onChange={(e) => onDomicilioPacienteChange(e.target.value)}
          disabled={disabled}
          placeholder="Opcional"
          maxLength={MAX_DOMICILIO_PACIENTE}
          autoComplete="off"
          className="input w-full"
        />
      </div>
      <div className="field">
        <label htmlFor={domicilioEntregaId} className="field-label">
          Domicilio de entrega <span className="font-normal text-zinc-500">(opcional)</span>
        </label>
        <input
          id={domicilioEntregaId}
          name="domicilioEntrega"
          value={domicilioEntrega}
          onChange={(e) => onDomicilioEntregaChange(e.target.value)}
          disabled={disabled}
          placeholder="Vacío = domicilio receta"
          maxLength={MAX_DOMICILIO_PACIENTE}
          autoComplete="off"
          className="input w-full"
        />
      </div>
    </>
  );
}

export interface PanelesImportacionProps extends CamposDomicilioProps {
  importacion: VistaPreviaImportacion;
  personaIdBase: string;
  pacienteNuevo: {
    nombre: string;
    apellido: string;
    confirmado: boolean;
    telefono: string;
    dni: string;
  };
  onPacienteNuevoChange: (patch: Partial<PanelesImportacionProps["pacienteNuevo"]>) => void;
  medicoNuevo: {
    nombre: string;
    apellido: string;
    confirmado: boolean;
    matricula: string;
    matriculaJurisdiccion: JurisdiccionMatricula;
  };
  onMedicoNuevoChange: (patch: Partial<PanelesImportacionProps["medicoNuevo"]>) => void;
}

export function PanelesImportacion({
  importacion,
  personaIdBase,
  pacienteNuevo,
  onPacienteNuevoChange,
  medicoNuevo,
  onMedicoNuevoChange,
  disabled,
  domicilioPacienteId,
  domicilioPaciente,
  onDomicilioPacienteChange,
  domicilioEntregaId,
  domicilioEntrega,
  onDomicilioEntregaChange,
}: PanelesImportacionProps) {
  return (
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
              onChange={onPacienteNuevoChange}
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
                    onChange={(e) => onPacienteNuevoChange({ dni: e.target.value })}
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
                  onChange={(e) => onPacienteNuevoChange({ telefono: e.target.value })}
                  className="input"
                />
              </div>
            </div>
          </>
        )}
        <div className="mt-3 grid gap-3 @sm:grid-cols-2">
          <CamposDomicilio
            disabled={disabled}
            domicilioPacienteId={domicilioPacienteId}
            domicilioPaciente={domicilioPaciente}
            onDomicilioPacienteChange={onDomicilioPacienteChange}
            domicilioEntregaId={domicilioEntregaId}
            domicilioEntrega={domicilioEntrega}
            onDomicilioEntregaChange={onDomicilioEntregaChange}
          />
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
              onChange={onMedicoNuevoChange}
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
                  onChange={(e) => onMedicoNuevoChange({ matricula: e.target.value })}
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
                  onChange={(e) => onMedicoNuevoChange({ matriculaJurisdiccion: e.target.value as JurisdiccionMatricula })}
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
  );
}

export interface SeccionPacienteMedicoProps extends CamposDomicilioProps {
  personaIdBase: string;
  pacienteId: string;
  pacienteLabel: string;
  onElegirPaciente: (id: string, label: string) => void;
  medicoId: string;
  medicoLabel: string;
  onElegirMedico: (id: string, label: string) => void;
}

export function SeccionPacienteMedico({
  personaIdBase,
  disabled,
  pacienteId,
  pacienteLabel,
  onElegirPaciente,
  medicoId,
  medicoLabel,
  onElegirMedico,
  domicilioPacienteId,
  domicilioPaciente,
  onDomicilioPacienteChange,
  domicilioEntregaId,
  domicilioEntrega,
  onDomicilioEntregaChange,
}: SeccionPacienteMedicoProps) {
  return (
    <FormSection id={`${personaIdBase}-personas`} title="Paciente y médico" description="Escribí para buscar. Si no existe, lo creás desde la misma lista.">
      <div className="@container">
      <div className="grid gap-5 @3xl:grid-cols-2">
        <PacientePicker
          selectedId={pacienteId}
          selectedLabel={pacienteLabel}
          onSelect={onElegirPaciente}
          disabled={disabled}
        />
        <MedicoPicker
          selectedId={medicoId}
          selectedLabel={medicoLabel}
          onSelect={onElegirMedico}
          disabled={disabled}
        />
        {pacienteId ? (
          <CamposDomicilio
            disabled={disabled}
            domicilioPacienteId={domicilioPacienteId}
            domicilioPaciente={domicilioPaciente}
            onDomicilioPacienteChange={onDomicilioPacienteChange}
            domicilioEntregaId={domicilioEntregaId}
            domicilioEntrega={domicilioEntrega}
            onDomicilioEntregaChange={onDomicilioEntregaChange}
          />
        ) : null}
      </div>
      </div>
    </FormSection>
  );
}

export interface SeccionDatosRecetaProps {
  mode: "crear" | "editar" | "importar";
  disabled: boolean;
  origen: OrigenReceta;
  personaIdBase: string;
  fechaId: string;
  fechaPrescripcion: string;
  onFechaPrescripcionChange: (value: string) => void;
  conValidaDesde: boolean;
  onConValidaDesdeChange: (checked: boolean) => void;
  fechaValidaDesdeId: string;
  fechaValidaDesde: string;
  onFechaValidaDesdeChange: (value: string) => void;
  inicialFechaValidaDesde?: string;
  importacionFechaValidaDesde?: string | null;
  diagnosticoCodigoId: string;
  diagnosticoCodigo: string;
  onDiagnosticoCodigoChange: (value: string) => void;
  diagnosticoDescripcionId: string;
  diagnosticoDescripcion: string;
  onDiagnosticoDescripcionChange: (value: string) => void;
}

export function SeccionDatosReceta({
  mode,
  disabled,
  origen,
  personaIdBase,
  fechaId,
  fechaPrescripcion,
  onFechaPrescripcionChange,
  conValidaDesde,
  onConValidaDesdeChange,
  fechaValidaDesdeId,
  fechaValidaDesde,
  onFechaValidaDesdeChange,
  inicialFechaValidaDesde,
  importacionFechaValidaDesde,
  diagnosticoCodigoId,
  diagnosticoCodigo,
  onDiagnosticoCodigoChange,
  diagnosticoDescripcionId,
  diagnosticoDescripcion,
  onDiagnosticoDescripcionChange,
}: SeccionDatosRecetaProps) {
  return (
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
              onValueChange={onFechaPrescripcionChange}
              min={mode === "editar" || conValidaDesde || importacionFechaValidaDesde ? undefined : fechaPrescripcionMinima(jornadaDe(new Date()))}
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
                onValueChange={onFechaValidaDesdeChange}
                // Unchanged `fechaValidaDesde` on edit is not re-checked (bounded only by prescription); changed dates must be within 1 month back to end of current month.
                min={mode === "editar" && fechaValidaDesde === inicialFechaValidaDesde ? fechaPrescripcion : [fechaPrescripcion, fechaPrescripcionMinima(jornadaDe(new Date()))].sort().at(-1)}
                max={mode === "editar" && fechaValidaDesde === inicialFechaValidaDesde ? undefined : ultimoDiaDelMes(jornadaDe(new Date()))}
              />
            </div>
          ) : null}
          {mode !== "importar" ? (
            <label className="toggle-switch max-w-64 text-[0.8125rem] leading-snug text-zinc-500" aria-label="La receta tiene una fecha de validez distinta de su fecha de prescripción">
              <input type="checkbox" role="switch" checked={conValidaDesde} disabled={disabled} onChange={(e) => onConValidaDesdeChange(e.target.checked)} />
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
            onChange={(e) => onDiagnosticoCodigoChange(e.target.value)}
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
            onChange={(e) => onDiagnosticoDescripcionChange(e.target.value)}
            disabled={disabled}
            aria-label="Diagnóstico (descripción)"
            className="input w-full"
          />
        </div>
      </div>
      </div>
    </FormSection>
  );
}

export interface NombreAConfirmarProps {
  idBase: string;
  quien: "paciente" | "médico";
  nombreCompleto: string | null;
  requiereConfirmacion: boolean;
  valor: { nombre: string; apellido: string; confirmado: boolean };
  onChange: (patch: Partial<{ nombre: string; apellido: string; confirmado: boolean }>) => void;
}

/** For 3+ word names the split is a guess (spec "Separación de nombres"); explicit checkbox unlocks submit. */
export function NombreAConfirmar({ idBase, quien, nombreCompleto, requiereConfirmacion, valor, onChange }: NombreAConfirmarProps) {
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
