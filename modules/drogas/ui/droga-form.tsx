"use client";

/**
 * Crear/editar droga form (openspec/specs/sinonimos-droga/spec.md). On alta, `clase` follows the name's suggestion
 * until manually changed; on edición it is never auto-changed.
 */
import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import type { DrogaExistente } from "./buscar-drogas-catalogo-action";
import { Check, Plus, X } from "lucide-react";
import { crearDrogaAction, editarDrogaAction } from "./actions";
import type { DrogaCreada } from "./action-state";
import { DrogasExistentesAviso, coincidenciaExacta, useDrogasExistentes } from "./drogas-existentes";
import { FormulaEditor, type ComponenteOpcion, type FormulaInicial } from "./formula-editor";
import { normalizarTexto } from "../domain/normalizar";
import { SINONIMO_MAX_LARGO } from "../domain/sinonimo";
import { SimpleForm } from "@/shared/ui/simple-form";
import { NumeroInput } from "@/shared/ui/numero-input";
import { agregarYEnfocar, filaDeLista } from "@/shared/ui/enfocar-al-agregar";
import { toast } from "@/shared/ui/toast";
import { CLASES_DROGA, CLASE_DROGA_LABELS, TIPOS_CONTROL, TIPO_CONTROL_LABELS, type ClaseDroga } from "@/modules/drogas/domain/droga";
import { sugerirClase, type SugerenciaClase } from "@/modules/drogas/domain/sugerir-clase";
import { numeroParaInput } from "@/shared/decimal/numero-ingresado";

export interface UnidadOpcion {
  id: string;
  nombre: string;
  simbolo: string;
}

export interface DrogaFormProps {
  mode: "crear" | "editar";
  unidades: UnidadOpcion[];
  droga?: {
    id: string;
    nombre: string;
    unidadBaseId: string;
    esControlada: boolean;
    tipoControl: string;
    clase: string;
    stockMinimo: string;
    sugerirDilucion: boolean;
    /** Accepts U.I. in recetas and U.I./g partidas. */
    seDosificaEnUi?: boolean;
    /** Its partidas may declare potencia above 100 %. */
    admiteConcentracion?: boolean;
    tienePartidas: boolean;
    sinonimos: readonly { id: string; texto: string }[];
  };
  disabled: boolean;
  /** Alta only: redirects after creation; confirmation moves to a toast. */
  volverA?: string;
  /** Alta only: initial name (e.g. from an imported row); `clase` follows it like typed input. */
  nombreInicial?: string;
  /** Alta only: called with the created droga instead of navigating (dialog mode). */
  onCreada?: (droga: DrogaCreada) => void;
  /** Contralor digital activo: making the droga controlled asks for its saldo de apertura (openspec/specs/existencia-inicial/spec.md R12). */
  contralorActivo?: boolean;
  /** "Se elabora en la farmacia" (openspec/changes/lotes-elaborados EL3); absent = quick alta, leaves fórmula untouched. */
  formula?: { opciones: readonly ComponenteOpcion[]; inicial: FormulaInicial | null; esComponenteDe: readonly string[] };
}

export function DrogaForm({ mode, unidades, droga, disabled, volverA, nombreInicial = "", onCreada, contralorActivo = false, formula }: DrogaFormProps) {
  const router = useRouter();
  const action = mode === "crear" ? crearDrogaAction : editarDrogaAction;
  const clasificacionDisabled = disabled || (mode === "editar" && (droga?.tienePartidas ?? false));
  const nombreDeArranque = droga?.nombre ?? (mode === "crear" ? nombreInicial : "");
  const [sugerencia, setSugerencia] = useState<SugerenciaClase | null>(() => (mode === "crear" && nombreDeArranque ? sugerirClase(nombreDeArranque) : null));
  const [clase, setClase] = useState<ClaseDroga>((droga?.clase as ClaseDroga | undefined) ?? sugerencia?.clase ?? "DROGA");
  const [claseElegida, setClaseElegida] = useState(mode === "editar");
  const [nombre, setNombre] = useState(nombreDeArranque);
  // Mirrors unidadBaseId select so FormulaEditor shows its símbolo.
  const [unidadBaseId, setUnidadBaseId] = useState(droga?.unidadBaseId ?? "");
  const [sinonimos, setSinonimos] = useState(() => filasCargadas(droga));
  const [siguienteKey, setSiguienteKey] = useState(0);
  const [tipoControl, setTipoControl] = useState(droga?.tipoControl ?? "NINGUNO");
  const [seDosificaEnUi, setSeDosificaEnUi] = useState(droga?.seDosificaEnUi ?? false);
  // Bumped after each alta so the fórmula section resets for the next one.
  const [altas, setAltas] = useState(0);
  const avisoId = useId();

  // Sync local state when the page re-renders with newly saved droga data.
  const firma = droga ? [droga.nombre, ...droga.sinonimos.map((s) => s.id)].join("\u0000") : "";
  const [firmaCargada, setFirmaCargada] = useState(firma);
  const [recientes, setRecientes] = useState<ReadonlySet<string>>(new Set());
  if (firma !== firmaCargada) {
    // Highlight newly added synonyms briefly.
    const antes = new Set(sinonimos.flatMap((f) => (f.guardadoId ? [f.guardadoId] : [])));
    setRecientes(new Set((droga?.sinonimos ?? []).filter((s) => !antes.has(s.id)).map((s) => s.id)));
    setFirmaCargada(firma);
    setNombre(droga?.nombre ?? "");
    setSinonimos(filasCargadas(droga));
  }

  useEffect(() => {
    if (recientes.size === 0) return;
    const timer = setTimeout(() => setRecientes(new Set()), RESALTADO_MS);
    return () => clearTimeout(timer);
  }, [recientes]);

  const guardadosVisibles = new Set(sinonimos.flatMap((f) => (f.guardadoId ? [f.guardadoId] : [])));
  const sinGuardar =
    !!droga && (sinonimos.some((f) => !f.guardadoId && normalizarTexto(f.texto).length > 0) || droga.sinonimos.some((s) => !guardadosVisibles.has(s.id)));

  const esAlta = mode === "crear";
  const pideSaldoApertura = contralorActivo && tipoControl !== "NINGUNO" && (esAlta || tipoControl !== droga?.tipoControl);
  const cambiaNombre = esAlta || normalizarTexto(nombre) !== normalizarTexto(droga?.nombre ?? "");
  const existentes = sinEstaDroga(useDrogasExistentes(cambiaNombre ? nombre : ""), droga?.id);
  const nombreOcupado = coincidenciaExacta(nombre, existentes)?.baja === false;

  function agregarFila() {
    setSinonimos((filas) => [...filas, { key: `n-${siguienteKey}`, texto: "" }]);
    setSiguienteKey((k) => k + 1);
  }

  function onSuccess(state: { message?: string; droga?: DrogaCreada }) {
    setNombre("");
    setUnidadBaseId("");
    setSeDosificaEnUi(false);
    setSinonimos([]);
    setAltas((n) => n + 1);
    if (onCreada && state.droga) {
      if (state.message) toast(state.message);
      onCreada(state.droga);
    } else if (volverA) {
      if (state.message) toast(state.message);
      router.push(volverA);
    }
  }

  function onNombre(nombre: string) {
    setNombre(nombre);
    if (claseElegida) return;
    const nueva = sugerirClase(nombre);
    setSugerencia(nueva);
    setClase(nueva?.clase ?? "DROGA");
  }

  return (
    <SimpleForm
      // Container query needed because the form also renders inside narrow split-layout columns (~280px).
      className="@container"
      action={action}
      accion={mode === "crear" ? "drogas.crear" : "drogas.editar"}
      submitLabel={mode === "crear" ? "Crear insumo" : "Guardar cambios"}
      submitDisabled={nombreOcupado}
      submitDisabledReason={nombreOcupado ? "Ya existe un insumo con ese nombre." : undefined}
      onSuccess={esAlta ? onSuccess : undefined}
    >
      {mode === "editar" && droga ? (
        <>
          <input type="hidden" name="id" value={droga.id} />
          <input type="hidden" name="versionNombre" value={droga.nombre} />
          <input type="hidden" name="versionUnidadBaseId" value={droga.unidadBaseId} />
          <input type="hidden" name="versionEsControlada" value={String(droga.esControlada)} />
          <input type="hidden" name="versionTipoControl" value={droga.tipoControl} />
          <input type="hidden" name="versionClase" value={droga.clase} />
          <input type="hidden" name="versionStockMinimo" value={droga.stockMinimo} />
        </>
      ) : null}

      <div className="field">
        <label htmlFor="nombre" className="field-label">
          Nombre
        </label>
        <input
          id="nombre"
          name="nombre"
          defaultValue={nombreDeArranque}
          required
          disabled={disabled}
          autoComplete="off"
          onChange={(e) => onNombre(e.target.value)}
          aria-describedby={existentes.length > 0 ? avisoId : undefined}
          className="input"
        />
        <DrogasExistentesAviso id={avisoId} texto={nombre} drogas={existentes} />
      </div>

      {droga ? (
        <>
          <input type="hidden" name="sinonimosEnviados" value="1" disabled={disabled} />
          {droga.sinonimos.map((s) => (
            <input key={s.id} type="hidden" name="sinonimosCargados" value={s.id} disabled={disabled} />
          ))}
        </>
      ) : null}
      <fieldset className="field">
        <legend className="field-label">
          Otros nombres <span className="font-normal text-zinc-400">(opcional)</span>
        </legend>
        {sinonimos.map((fila, i) =>
          fila.guardadoId ? (
            <SinonimoGuardado
              key={fila.key}
              index={i}
              texto={fila.texto}
              reciente={recientes.has(fila.guardadoId)}
              disabled={disabled}
              onQuitar={() => setSinonimos((filas) => filas.filter((f) => f.key !== fila.key))}
            />
          ) : (
            <SinonimoFila
              key={fila.key}
              index={i}
              texto={fila.texto}
              nombre={nombre}
              drogaId={droga?.id}
              disabled={disabled}
              onChange={(texto) => setSinonimos((filas) => filas.map((f) => (f.key === fila.key ? { ...f, texto } : f)))}
              onQuitar={() => setSinonimos((filas) => filas.filter((f) => f.key !== fila.key))}
            />
          ),
        )}
        {sinGuardar ? (
          <p role="status" className="mb-2 text-xs text-amber-700">
            Hay cambios en otros nombres sin guardar: tocá «Guardar cambios».
          </p>
        ) : null}
        <button type="button" onClick={() => agregarYEnfocar(agregarFila, () => filaDeLista("sinonimo"))} disabled={disabled} className="btn btn-ghost btn-sm self-start">
          <Plus className="size-4" aria-hidden />
          Agregar otro nombre
        </button>
        <p className="field-help">
          Sinónimos de la misma sustancia, no drogas aparte: por ejemplo «Petrolato» para «Vaselina sólida», como figura en recetas o facturas. Buscando
          cualquiera de ellos se encuentra esta droga; recetas, libros y etiquetas usan siempre el nombre principal.
        </p>
      </fieldset>

      <div className="field @lg:max-w-[50%]">
        <label htmlFor="clase" className="field-label">
          Clase
        </label>
        <select
          id="clase"
          name="clase"
          value={clase}
          disabled={disabled}
          onChange={(e) => {
            setClase(e.target.value as ClaseDroga);
            setClaseElegida(true);
          }}
          aria-describedby="clase-ayuda"
          className="input"
        >
          {CLASES_DROGA.map((c) => (
            <option key={c} value={c}>
              {CLASE_DROGA_LABELS[c]}
            </option>
          ))}
        </select>
        <p id="clase-ayuda" className="field-help">
          {!claseElegida && sugerencia ? `Sugerido por «${sugerencia.motivo}» en el nombre. ` : ""}
          Excipientes y materiales llevan stock y costo, pero no van al libro recetario ni pueden ser controlados.
        </p>
      </div>

      <div className="grid gap-4 @lg:grid-cols-2">
        <div className="field">
          <label htmlFor="unidadBaseId" className="field-label">
            Unidad base
          </label>
          <select
            id="unidadBaseId"
            name="unidadBaseId"
            defaultValue={droga?.unidadBaseId ?? ""}
            onChange={(e) => setUnidadBaseId(e.target.value)}
            required
            disabled={clasificacionDisabled}
            className="input"
          >
            <option value="" disabled>
              Elegí una unidad
            </option>
            {unidades.map((unidad) => (
              <option key={unidad.id} value={unidad.id}>
                {unidad.nombre} ({unidad.simbolo})
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="tipoControl" className="field-label">
            Tipo de control
          </label>
          <select
            id="tipoControl"
            name="tipoControl"
            defaultValue={droga?.tipoControl ?? "NINGUNO"}
            disabled={clasificacionDisabled}
            onChange={(e) => setTipoControl(e.target.value)}
            className="input"
          >
            {TIPOS_CONTROL.map((tipo) => (
              <option key={tipo} value={tipo}>
                {TIPO_CONTROL_LABELS[tipo]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="field-help -mt-1">
        Unidad en la que se utiliza la droga en el laboratorio. El stock y el libro contralor se registran en esta unidad; las compras se convierten automáticamente,
        independientemente de la unidad indicada en la factura.
      </p>
      {clasificacionDisabled && mode === "editar" ? (
        <p className="field-help -mt-1">Esta droga ya tiene partidas: la unidad base y el tipo de control no se pueden modificar.</p>
      ) : null}

      {pideSaldoApertura ? (
        <div className="field @lg:max-w-[50%]">
          <label htmlFor="saldoAperturaContralor" className="field-label">
            Saldo de apertura del libro contralor
          </label>
          <NumeroInput
            id="saldoAperturaContralor"
            name="saldoAperturaContralor"
            required
            disabled={disabled}
            aria-describedby="saldo-apertura-ayuda"
            className="input font-mono"
          />
          <p id="saldo-apertura-ayuda" className="field-help">
            El saldo que figura en el libro manual para esta droga, en su unidad base (0 si la farmacia nunca la tuvo). Abre su cuenta en el libro contralor.
          </p>
        </div>
      ) : null}

      <div className="field @lg:max-w-[50%]">
        <label htmlFor="stockMinimo" className="field-label">
          Stock mínimo
        </label>
        <NumeroInput id="stockMinimo" name="stockMinimo" defaultValue={numeroParaInput(droga?.stockMinimo ?? "0")} required disabled={disabled} className="input font-mono" />
        <p className="field-help">En principio activo: con lotes diluidos, la alerta compara el stock activo.</p>
      </div>

      <input type="hidden" name="seDosificaEnUiEnviado" value="1" disabled={disabled} />
      {clase === "DROGA" ? (
        <div className="field">
          <label htmlFor="seDosificaEnUi" className="toggle-switch items-start text-[0.8125rem] font-medium text-zinc-900">
            <input
              id="seDosificaEnUi"
              name="seDosificaEnUi"
              type="checkbox"
              role="switch"
              className="mt-0.5"
              checked={seDosificaEnUi}
              onChange={(e) => setSeDosificaEnUi(e.target.checked)}
              disabled={disabled}
              aria-describedby="seDosificaEnUi-ayuda"
            />
            Se dosifica en U.I.
          </label>
          <p id="seDosificaEnUi-ayuda" className="field-help">
            Permite prescribir en unidades internacionales (U.I.) y cargar partidas en U.I./g. Requiere unidad base de masa (g, mg).
          </p>
        </div>
      ) : null}

      <div className="field">
        <input type="hidden" name="sugerirDilucionEnviado" value="1" disabled={disabled} />
        <label htmlFor="sugerirDilucion" className="toggle-switch items-start text-[0.8125rem] font-medium text-zinc-900">
          <input
            key={altas}
            id="sugerirDilucion"
            name="sugerirDilucion"
            type="checkbox"
            role="switch"
            className="mt-0.5"
            defaultChecked={droga?.sugerirDilucion ?? false}
            disabled={disabled}
            aria-describedby="sugerirDilucion-ayuda"
          />
          Sugerir siempre un lote diluido
        </label>
        <p id="sugerirDilucion-ayuda" className="field-help">
          Al pesarla, sugiere usar un lote diluido (o crear una dilución) para mayor precisión, aunque la balanza pueda pesar la dosis.
        </p>
      </div>

      <div className="field">
        <input type="hidden" name="admiteConcentracionEnviado" value="1" disabled={disabled} />
        <label htmlFor="admiteConcentracion" className="toggle-switch items-start text-[0.8125rem] font-medium text-zinc-900">
          <input
            key={altas}
            id="admiteConcentracion"
            name="admiteConcentracion"
            type="checkbox"
            role="switch"
            className="mt-0.5"
            defaultChecked={droga?.admiteConcentracion ?? false}
            disabled={disabled}
            aria-describedby="admiteConcentracion-ayuda"
          />
          Admite concentración mayor a 100 %
        </label>
        <p id="admiteConcentracion-ayuda" className="field-help">
          Para extractos secos o lotes más concentrados que la droga registrada (un extracto 3:1 se carga como 300 %). Sin esto, una pureza mayor a 100 % se rechaza.
        </p>
      </div>

      {formula ? (
        <FormulaEditor
          key={altas}
          opciones={formula.opciones}
          inicial={formula.inicial}
          drogaId={droga?.id}
          esComponenteDe={formula.esComponenteDe}
          disabled={disabled}
          unidadSimbolo={unidades.find((u) => u.id === unidadBaseId)?.simbolo ?? null}
        />
      ) : null}
    </SimpleForm>
  );
}

const RESALTADO_MS = 4000;

interface FilaSinonimo {
  key: string;
  texto: string;
  guardadoId?: string;
}

function filasCargadas(droga: DrogaFormProps["droga"]): FilaSinonimo[] {
  return (droga?.sinonimos ?? []).map((s) => ({ key: `s-${s.id}`, texto: s.texto, guardadoId: s.id }));
}

function SinonimoGuardado({ index, texto, reciente, disabled, onQuitar }: { index: number; texto: string; reciente: boolean; disabled: boolean; onQuitar: () => void }) {
  return (
    <div
      className={`mb-2 flex items-center gap-2 rounded-md border px-3 py-1.5 text-[0.8125rem] transition-colors duration-700 ${
        reciente ? "border-emerald-300 bg-emerald-50" : "border-zinc-200 bg-zinc-50"
      }`}
    >
      <input type="hidden" name={`sinonimo-${index}`} value={texto} disabled={disabled} />
      <Check className={`size-4 shrink-0 ${reciente ? "text-emerald-600" : "text-zinc-400"}`} aria-hidden />
      <span className="min-w-0 flex-1 truncate text-zinc-800">{texto}</span>
      {reciente ? (
        <span role="status" className="text-xs font-medium text-emerald-700">
          Guardado
        </span>
      ) : null}
      <button type="button" onClick={onQuitar} disabled={disabled} aria-label={`Quitar «${texto}»`} className="btn btn-ghost btn-sm btn-icon -my-1 -mr-2">
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}

/** Exclude the droga being edited from its own duplicate check. */
function sinEstaDroga(drogas: DrogaExistente[], drogaId: string | undefined): DrogaExistente[] {
  return drogaId ? drogas.filter((d) => d.id !== drogaId) : drogas;
}

function SinonimoFila({
  index,
  texto,
  nombre,
  drogaId,
  disabled,
  onChange,
  onQuitar,
}: {
  index: number;
  texto: string;
  nombre: string;
  drogaId?: string;
  disabled: boolean;
  onChange: (texto: string) => void;
  onQuitar: () => void;
}) {
  const id = useId();
  const existentes = sinEstaDroga(useDrogasExistentes(texto), drogaId);
  const ocupado = coincidenciaExacta(texto, existentes);
  const esElNombre = normalizarTexto(texto).length > 0 && normalizarTexto(texto) === normalizarTexto(nombre);
  const aviso = esElNombre
    ? "Es el mismo nombre principal."
    : ocupado && !ocupado.baja
      ? normalizarTexto(ocupado.nombre) === normalizarTexto(texto)
        ? `«${ocupado.nombre}» ya es otra droga.`
        : `Ya es otro nombre de «${ocupado.nombre}».`
      : null;

  return (
    <div data-fila="sinonimo" className="mb-2">
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="sr-only">
          Otro nombre {index + 1}
        </label>
        <input
          id={id}
          name={`sinonimo-${index}`}
          value={texto}
          onChange={(e) => onChange(e.target.value)}
          maxLength={SINONIMO_MAX_LARGO}
          disabled={disabled}
          autoComplete="off"
          aria-describedby={aviso ? `${id}-aviso` : undefined}
          className="input"
        />
        <button type="button" onClick={onQuitar} disabled={disabled} aria-label={`Quitar el otro nombre ${index + 1}`} className="btn btn-ghost btn-sm btn-icon">
          <X className="size-4" aria-hidden />
        </button>
      </div>
      {aviso ? (
        <p id={`${id}-aviso`} role="status" className="mt-1 text-xs text-red-700">
          {aviso}
        </p>
      ) : null}
    </div>
  );
}
