/**
 * Pure receta domain rules. State machine mirrors DB trigger `fsj.receta_validar_transicion_estado`
 * (openspec/specs/libro-recetario-y-contralor/spec.md §1); V1-V12 pre-checks come from openspec/specs/ficha-tecnica/spec.md.
 * V5 (net CSP > 0) is deliberately deferred to `calcularFichaTecnica` because it needs base-unit resolution.
 */
import { z } from "zod";
import { Decimal, dec } from "@/shared/decimal";
import { ValidationError } from "@/shared/errors";
import { formatNumero } from "@/shared/format/cantidad";
import type { FormaFarmaceutica, ModoExpresion } from "@/modules/elaboracion/domain/calcular-ficha-tecnica";
import { cantidadDesdeConcentracion, problemaConcentracion, textoConcentracion } from "@/modules/elaboracion/domain/concentracion";
import { FORMA_FARMACEUTICA_LABELS } from "@/shared/labels/enum-labels";

export type { FormaFarmaceutica, ModoExpresion };

export const FORMAS_FARMACEUTICAS = [
  "CAPSULA",
  "COMPRIMIDO",
  "CREMA",
  "GEL",
  "UNGUENTO",
  "JARABE",
  "SOLUCION_USO_INTERNO",
  "SOLUCION_USO_EXTERNO",
  "SUSPENSION",
  "POLVO",
  "OVULO",
  "SUPOSITORIO",
  "LOCION",
] as const satisfies readonly FormaFarmaceutica[];

export const MODOS_EXPRESION = ["TOTAL", "POR_DOSIS", "CS", "CSP", "CONCENTRACION"] as const satisfies readonly ModoExpresion[];

export { FORMA_FARMACEUTICA_LABELS, ORIGEN_RECETA_LABELS } from "@/shared/labels/enum-labels";

const FORMAS_CAPSULARES: ReadonlySet<FormaFarmaceutica> = new Set(["CAPSULA", "COMPRIMIDO"]);

/** Capsular formas take a dose fraction per unit and fill their c.s.p. by volume, so they have no c.s.p. total. */
export function esFormaCapsular(forma: FormaFarmaceutica): boolean {
  return FORMAS_CAPSULARES.has(forma);
}

export type OrigenReceta = "PRESENCIAL" | "DIGITAL_PDF" | "DIGITAL_FOTO";
export const ORIGENES_RECETA = ["PRESENCIAL", "DIGITAL_PDF", "DIGITAL_FOTO"] as const satisfies readonly OrigenReceta[];

/** DIGITAL_PDF is enabled (discarded after reading, carrying `nroRecetaEmisor` per `receta_adjunto_digital_check`); DIGITAL_FOTO is out of scope. */
export const ORIGENES_HABILITADOS: readonly OrigenReceta[] = ["PRESENCIAL", "DIGITAL_PDF"];

export const MENSAJE_ORIGEN_PENDIENTE =
  "El origen digital por foto todavía no está disponible. Registrá la receta como presencial o importá el PDF de la receta digital.";

export const MENSAJE_ORIGEN_DIGITAL_SOLO_IMPORTACION =
  "Las recetas digitales se cargan importando su PDF, no desde la carga manual.";

export const MENSAJE_ORIGEN_DIGITAL_NO_MODIFICABLE = "El origen de una receta digital no se puede cambiar.";

export function validarOrigenHabilitado(origen: OrigenReceta): void {
  if (!ORIGENES_HABILITADOS.includes(origen)) {
    throw new ValidationError(MENSAJE_ORIGEN_PENDIENTE);
  }
}

export function esOrigenDigital(origen: OrigenReceta): boolean {
  return origen === "DIGITAL_PDF" || origen === "DIGITAL_FOTO";
}

/** Manual alta is always PRESENCIAL; edits keep the existing origen (digital recetas only enter via import, enforced by `receta_adjunto_digital_check`). */
export function validarOrigenCargaManual(origen: OrigenReceta, origenActual: OrigenReceta | null): void {
  validarOrigenHabilitado(origen);
  if (origen === origenActual) return;
  if (origenActual !== null && esOrigenDigital(origenActual)) {
    throw new ValidationError(MENSAJE_ORIGEN_DIGITAL_NO_MODIFICABLE);
  }
  if (esOrigenDigital(origen)) {
    throw new ValidationError(MENSAJE_ORIGEN_DIGITAL_SOLO_IMPORTACION);
  }
}

/** CIE-10 code matching DB constraint `receta_diagnostico_codigo_check` (e.g. "E66.0"). */
export const DIAGNOSTICO_CODIGO_REGEX = /^[A-Z][0-9]{2}(\.[0-9A-Z]{1,4})?$/;

export function normalizarDiagnosticoCodigo(codigo: string): string {
  return codigo.trim().toUpperCase();
}

export function esDiagnosticoCodigoValido(codigo: string): boolean {
  return DIAGNOSTICO_CODIGO_REGEX.test(codigo);
}

export const diagnosticoCodigoOpcional = z
  .string()
  .optional()
  .nullable()
  .transform((value, ctx) => {
    if (!value || value.trim().length === 0) return null;
    const codigo = normalizarDiagnosticoCodigo(value);
    if (!esDiagnosticoCodigoValido(codigo)) {
      ctx.addIssue({ code: "custom", message: "El código de diagnóstico debe tener formato CIE-10 (por ejemplo, E66.0)." });
      return z.NEVER;
    }
    return codigo;
  });

/** App-level cap (no DB limit; PDF import truncates to this). */
export const MAX_DOMICILIO_PACIENTE = 300;

/** Kept per receta, not on the paciente. */
export const domicilioPacienteOpcional = z
  .string()
  .trim()
  .max(MAX_DOMICILIO_PACIENTE, `El domicilio del paciente no puede superar los ${MAX_DOMICILIO_PACIENTE} caracteres.`)
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null));

export const duracionTratamientoDiasOpcional = z
  .number()
  .int("La duración del tratamiento debe ser un número entero de días.")
  .positive("La duración del tratamiento debe ser mayor que 0.")
  .optional()
  .nullable()
  .transform((v) => v ?? null);

export type EstadoReceta =
  | "PENDIENTE_PREPARACION"
  | "EN_PREPARACION"
  | "PREPARADA"
  | "ENVIADA_PEND_FIRMA"
  | "ENTREGADA"
  | "ANULADA"
  | "RETIRO_VENCIDO";

export const ESTADOS_RECETA = [
  "PENDIENTE_PREPARACION",
  "EN_PREPARACION",
  "PREPARADA",
  "ENVIADA_PEND_FIRMA",
  "ENTREGADA",
  "ANULADA",
  "RETIRO_VENCIDO",
] as const satisfies readonly EstadoReceta[];

export const ESTADOS_TERMINALES: ReadonlySet<EstadoReceta> = new Set(["ENTREGADA", "ANULADA"]);

/** Mirrors `fsj.receta_validar_transicion_estado`. RETIRO_VENCIDO is not terminal (can reactivate or annul: openspec/specs/retiro-vencido/spec.md). */
export function esEstadoTerminal(estado: EstadoReceta): boolean {
  return ESTADOS_TERMINALES.has(estado);
}

const ESTADOS_FUERA_DE_CURSO: ReadonlySet<EstadoReceta> = new Set(["ENTREGADA", "ANULADA", "RETIRO_VENCIDO"]);

/** Excludes RETIRO_VENCIDO (unlike `esEstadoTerminal`): it can still be reactivated/annulled, but is no longer active work. */
export function esRecetaEnCurso(estado: EstadoReceta): boolean {
  return !ESTADOS_FUERA_DE_CURSO.has(estado);
}

export function puedeAnular(estado: EstadoReceta): boolean {
  return !esEstadoTerminal(estado);
}

/**
 * Callers must also check `existeFichaConPreparacionParaReceta` (a stock-reserved receta is still
 * PENDIENTE_PREPARACION but not editable until released; openspec/specs/reserva-stock-preparacion/spec.md).
 */
export function esEstadoEditable(estado: EstadoReceta): boolean {
  return estado === "PENDIENTE_PREPARACION";
}

/** `fechaPrescripcion` must not be future relative to the tenant's `fsj.jornada_actual` (ISO `YYYY-MM-DD`). */
export function esFechaPrescripcionValida(fechaPrescripcion: string, jornadaActual: string): boolean {
  return fechaPrescripcion <= jornadaActual;
}

/** One calendar month back from `jornadaActual`, clamped to the previous month's last day (e.g. 03-31 -> 02-28/29). */
export function fechaPrescripcionMinima(jornadaActual: string): string {
  const [year, month, day] = jornadaActual.split("-").map(Number);
  const ultimoDiaMesAnterior = new Date(Date.UTC(year, month - 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 2, Math.min(day, ultimoDiaMesAnterior))).toISOString().slice(0, 10);
}

export function esFechaPrescripcionVigente(fechaPrescripcion: string, jornadaActual: string): boolean {
  return fechaPrescripcion >= fechaPrescripcionMinima(jornadaActual);
}

/** Own `fechaValidaDesde` lasts one month back and cannot be in a future calendar month. */
export function esFechaValidaDesdeVigente(fechaValidaDesde: string, jornadaActual: string): boolean {
  return fechaValidaDesde >= fechaPrescripcionMinima(jornadaActual) && fechaValidaDesde <= ultimoDiaDelMes(jornadaActual);
}

/** Same vigencia as the confirmation, checked when the PDF or link is read so an expired receta never reaches the form. */
export function motivoRecetaImportadaNoVigente(
  fechaPrescripcion: string,
  fechaValidaDesde: string | null,
  jornadaActual: string,
): string | null {
  if (fechaValidaDesde === null || fechaValidaDesde === fechaPrescripcion) {
    return esFechaPrescripcionVigente(fechaPrescripcion, jornadaActual)
      ? null
      : "La receta está vencida: tiene más de un mes desde su prescripción.";
  }
  if (fechaValidaDesde > ultimoDiaDelMes(jornadaActual)) return "La fecha de validez de la receta es de un mes próximo.";
  return esFechaValidaDesdeVigente(fechaValidaDesde, jornadaActual)
    ? null
    : "La receta está vencida: tiene más de un mes desde su fecha de validez.";
}

export function ultimoDiaDelMes(jornadaActual: string): string {
  const [year, month] = jornadaActual.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

export interface ComponenteInput {
  drogaId: string;
  /** Decimal string, or `null` for CS/CSP (V7); for CONCENTRACION, the prescribed value (5 in "5 %"). */
  cantidad: string | null;
  unidadMedidaId: string;
  modoExpresion: ModoExpresion;
  /** CONCENTRACION only: denominator unit (e.g. mL in "5 mg/mL"); null/omitted means %. */
  unidadReferenciaId?: string | null;
  drogaAliasId?: string | null;
}

export interface ItemInput {
  descripcion?: string | null;
  formaFarmaceutica: FormaFarmaceutica;
  cantidadUnidades: number;
  fraccionDosisPorUnidad: string;
  cantidadTotal: string | null;
  unidadTotalId: string | null;
  observaciones?: string | null;
  /** Informational only. */
  posologia?: string | null;
  duracionTratamientoDias?: number | null;
  componentes: ComponenteInput[];
}

/** V1-V12 rule code (openspec/specs/ficha-tecnica/spec.md); kept for tests/diagnostics, never shown in user messages. */
export type ReglaReceta = "V1" | "V2" | "V4" | "V6" | "V7" | "V8" | "V9" | "V10" | "V11" | "V12";

export class ReglaRecetaError extends ValidationError {
  readonly regla: ReglaReceta;

  constructor(regla: ReglaReceta, message: string, options?: { fields?: string[] }) {
    super(message, options);
    this.regla = regla;
  }
}

function parseDecimalOrFail(value: string, regla: ReglaReceta, message: string): Decimal {
  let parsed: Decimal;
  try {
    parsed = new Decimal(value);
  } catch {
    throw new ReglaRecetaError(regla, message);
  }
  if (!parsed.isFinite()) {
    throw new ReglaRecetaError(regla, message);
  }
  return parsed;
}

/** Pre-checks V1-V10 before hitting DB constraints (componentes have no order). */
export function validarItemsReceta(items: ItemInput[]): void {
  if (items.length === 0) {
    throw new ValidationError("La receta debe tener al menos un ítem.");
  }

  items.forEach((item, itemIdx) => {
    const n = itemIdx + 1;

    if (!Number.isInteger(item.cantidadUnidades) || item.cantidadUnidades <= 0) {
      throw new ReglaRecetaError("V9", `En el ítem ${n}, la cantidad de unidades debe ser un número entero mayor que 0.`);
    }

    const fraccion = parseDecimalOrFail(
      item.fraccionDosisPorUnidad,
      "V8",
      `En el ítem ${n}, la fracción de dosis por unidad no es un número válido.`,
    );
    if (fraccion.lessThanOrEqualTo(0) || fraccion.greaterThan(1)) {
      throw new ReglaRecetaError("V8", `En el ítem ${n}, la fracción de dosis por unidad debe ser mayor que 0 y menor o igual a 1.`);
    }

    if (item.duracionTratamientoDias !== undefined && item.duracionTratamientoDias !== null) {
      if (!Number.isInteger(item.duracionTratamientoDias) || item.duracionTratamientoDias <= 0) {
        throw new ValidationError(`En el ítem ${n}, la duración del tratamiento debe ser un número entero de días mayor que 0.`);
      }
    }

    if (item.componentes.length === 0) {
      throw new ReglaRecetaError("V1", `El ítem ${n} debe tener al menos un componente.`);
    }

    item.componentes.forEach((c, compIdx) => {
      const m = compIdx + 1;
      const requiereCantidad = c.modoExpresion === "TOTAL" || c.modoExpresion === "POR_DOSIS" || c.modoExpresion === "CONCENTRACION";
      if (requiereCantidad) {
        if (c.cantidad === null) {
          throw new ReglaRecetaError("V6", `En el ítem ${n}, el componente ${m} (${c.modoExpresion}) requiere una cantidad mayor que 0.`);
        }
        const cantidad = parseDecimalOrFail(c.cantidad, "V6", `En el ítem ${n}, el componente ${m} tiene una cantidad inválida.`);
        if (cantidad.lessThanOrEqualTo(0)) {
          throw new ReglaRecetaError("V6", `En el ítem ${n}, el componente ${m} (${c.modoExpresion}) requiere una cantidad mayor que 0.`);
        }
      } else if (c.cantidad !== null) {
        throw new ReglaRecetaError("V7", `En el ítem ${n}, el componente ${m} (${c.modoExpresion}) no debe tener cantidad.`);
      }
      if (c.modoExpresion !== "CONCENTRACION" && c.unidadReferenciaId) {
        throw new ReglaRecetaError("V7", `En el ítem ${n}, el componente ${m} solo lleva unidad de referencia si se expresa como concentración.`);
      }
    });

    const conConcentracion = item.componentes.some((c) => c.modoExpresion === "CONCENTRACION");
    if (conConcentracion && (esFormaCapsular(item.formaFarmaceutica) || item.cantidadTotal === null || item.unidadTotalId === null)) {
      throw new ReglaRecetaError(
        "V10",
        `En el ítem ${n}, un componente expresado como concentración requiere un preparado que no sea cápsula ni comprimido, con la cantidad a preparar y su unidad.`,
      );
    }

    const csp = item.componentes.filter((c) => c.modoExpresion === "CSP");
    if (csp.length > 1) {
      throw new ReglaRecetaError("V2", `El ítem ${n} tiene más de un componente csp (solo se permite uno).`);
    }

    // V4 applies only to non-capsular formas (openspec/specs/ficha-tecnica/spec.md).
    const esCapsular = esFormaCapsular(item.formaFarmaceutica);
    if (csp.length === 1 && !esCapsular && (item.cantidadTotal === null || item.unidadTotalId === null)) {
      throw new ReglaRecetaError(
        "V4",
        `En el ítem ${n}, un componente csp en una forma no capsular requiere cargar la cantidad total y su unidad.`,
      );
    }
  });
}

/** `%` concentrations have no unit of their own; stored in the droga's base unit (magnitude sets p/p, p/v, v/v, v/p). */
export function unidadDeComponente(
  c: Pick<ComponenteInput, "drogaId" | "unidadMedidaId" | "modoExpresion" | "unidadReferenciaId">,
  unidadesBase: ReadonlyMap<string, string>,
): string {
  if (c.modoExpresion !== "CONCENTRACION" || c.unidadReferenciaId) return c.unidadMedidaId;
  return unidadesBase.get(c.drogaId) ?? c.unidadMedidaId;
}

export function conUnidadBaseEnPorcentajes(items: readonly ItemInput[], unidadesBase: ReadonlyMap<string, string>): ItemInput[] {
  return items.map((item) => ({ ...item, componentes: item.componentes.map((c) => ({ ...c, unidadMedidaId: unidadDeComponente(c, unidadesBase) })) }));
}

/** V10/V11 magnitude checks; run after `validarItemsReceta`. */
export function validarConcentracionesReceta(items: readonly ItemInput[], magnitudes: ReadonlyMap<string, string>): void {
  items.forEach((item, itemIdx) => {
    const n = itemIdx + 1;
    item.componentes.forEach((c, compIdx) => {
      if (c.modoExpresion !== "CONCENTRACION") return;
      const unidad = magnitudes.get(c.unidadMedidaId);
      const total = item.unidadTotalId ? magnitudes.get(item.unidadTotalId) : undefined;
      const referencia = c.unidadReferenciaId ? magnitudes.get(c.unidadReferenciaId) : null;
      if (unidad === undefined || total === undefined || referencia === undefined) return;
      const problema = problemaConcentracion({ tipoMagnitud: unidad }, referencia === null ? null : { tipoMagnitud: referencia }, { tipoMagnitud: total });
      const m = compIdx + 1;
      if (problema === "TOTAL_SIN_MAGNITUD") {
        throw new ReglaRecetaError("V10", `En el ítem ${n}, la concentración del componente ${m} requiere la cantidad a preparar en masa o volumen (g, mL…).`);
      }
      if (problema === "PORCENTAJE_SIN_MAGNITUD") {
        throw new ReglaRecetaError(
          "V11",
          `En el ítem ${n}, el componente ${m} expresado en % tiene que estar en una unidad de masa o volumen.`,
          { fields: [`item-${itemIdx}-comp-${compIdx}-unidad`] },
        );
      }
      if (problema === "REFERENCIA_OTRA_MAGNITUD") {
        throw new ReglaRecetaError(
          "V11",
          `En el ítem ${n}, la concentración del componente ${m} tiene que ser «por» una unidad de la misma magnitud que la cantidad a preparar.`,
        );
      }
    });
  });
}

export interface DrogaParaValidarUi {
  nombre: string;
  seDosificaEnUi: boolean;
}

/** UI3 (openspec/specs/unidad-internacional/spec.md): U.I. (`ACTIVIDAD`) is only allowed for `seDosificaEnUi` drogas, never as % or CS/CSP. */
export function validarComponentesUi(
  items: readonly ItemInput[],
  magnitudes: ReadonlyMap<string, string>,
  drogas: ReadonlyMap<string, DrogaParaValidarUi>,
): void {
  items.forEach((item, itemIdx) => {
    const n = itemIdx + 1;
    item.componentes.forEach((c, compIdx) => {
      if (magnitudes.get(c.unidadMedidaId) !== "ACTIVIDAD") return;
      const m = compIdx + 1;
      const fields = [`item-${itemIdx}-comp-${compIdx}-unidad`];
      if (c.modoExpresion === "CS" || c.modoExpresion === "CSP") {
        throw new ValidationError(
          `En el ítem ${n}, el componente ${m} (${c.modoExpresion}) no puede expresarse en U.I.`,
          { fields },
        );
      }
      if (c.modoExpresion === "CONCENTRACION" && !c.unidadReferenciaId) {
        throw new ReglaRecetaError(
          "V11",
          `En el ítem ${n}, el componente ${m} en U.I. debe expresar la concentración «por» una unidad (por ejemplo U.I./g), no como %.`,
          { fields },
        );
      }
      const droga = drogas.get(c.drogaId);
      if (!droga || !droga.seDosificaEnUi) {
        const etiquetaDroga = droga ? ` (${droga.nombre})` : "";
        throw new ValidationError(
          `En el ítem ${n}, el componente ${m}${etiquetaDroga} no admite U.I.: habilitá «Se dosifica en U.I.» en el catálogo de drogas.`,
          { fields },
        );
      }
    });
  });
}

export interface UnidadParaCordura {
  tipoMagnitud: string;
  factorABase: string;
  simbolo: string;
}

/** V12 sanity check: concentration cannot exceed total preparado (1 g/mL approximation across mass/volume); skips `ACTIVIDAD` (no fixed conversion). */
export function validarCorduraConcentraciones(items: readonly ItemInput[], unidades: ReadonlyMap<string, UnidadParaCordura>): void {
  items.forEach((item, itemIdx) => {
    const total = item.unidadTotalId ? unidades.get(item.unidadTotalId) : undefined;
    const cantidadTotal = item.cantidadTotal;
    if (!total || cantidadTotal === null) return;
    const totalEnBase = dec(cantidadTotal).times(total.factorABase);
    item.componentes.forEach((c, compIdx) => {
      if (c.modoExpresion !== "CONCENTRACION" || c.cantidad === null) return;
      const unidad = unidades.get(c.unidadMedidaId);
      const referencia = c.unidadReferenciaId ? unidades.get(c.unidadReferenciaId) : null;
      if (!unidad || referencia === undefined) return;
      if (unidad.tipoMagnitud === "ACTIVIDAD") return;
      const cantidadEnBase = cantidadDesdeConcentracion(c.cantidad, unidad, referencia, totalEnBase);
      if (!cantidadEnBase.greaterThan(totalEnBase)) return;
      const prescripta = textoConcentracion(formatNumero(c.cantidad), unidad.simbolo, referencia?.simbolo ?? null);
      const resultado = formatNumero(cantidadEnBase.dividedBy(unidad.factorABase).toDecimalPlaces(4).toString());
      throw new ReglaRecetaError(
        "V12",
        `En el ítem ${itemIdx + 1}, el componente ${compIdx + 1} (${prescripta} × ${formatNumero(cantidadTotal)} ${total.simbolo}) da ${resultado} ${unidad.simbolo}: más que todo el preparado. Revisá el valor y el «por».`,
      );
    });
  });
}

// Readable item summary for /auditoria so it does not show raw droga/unidad ids.
export interface NombresParaResumen {
  drogas: ReadonlyMap<string, string>;
  unidades: ReadonlyMap<string, string>;
  sinonimos?: ReadonlyMap<string, string>;
}

function resumirComponente(c: ComponenteInput, nombres: NombresParaResumen): string {
  const nombre = nombres.drogas.get(c.drogaId) ?? "droga desconocida";
  const sinonimo = c.drogaAliasId ? nombres.sinonimos?.get(c.drogaAliasId) : undefined;
  const droga = sinonimo ? `${sinonimo} (${nombre})` : nombre;
  const unidad = nombres.unidades.get(c.unidadMedidaId) ?? "";
  if (c.modoExpresion === "CS") return `${droga} c.s.`;
  if (c.modoExpresion === "CSP") return `${droga} c.s.p.`;
  if (c.modoExpresion === "CONCENTRACION") {
    const referencia = c.unidadReferenciaId ? (nombres.unidades.get(c.unidadReferenciaId) ?? "") : null;
    return `${droga} ${textoConcentracion(c.cantidad ?? "", unidad, referencia)}`;
  }
  const cantidad = `${c.cantidad ?? ""} ${unidad}`.trim();
  return `${droga} ${cantidad}${c.modoExpresion === "POR_DOSIS" ? " por dosis" : ""}`;
}

export function resumirItemsReceta(items: readonly ItemInput[], nombres: NombresParaResumen): string[] {
  return items.map((item) => {
    const forma = FORMA_FARMACEUTICA_LABELS[item.formaFarmaceutica] ?? item.formaFarmaceutica;
    const titulo = item.descripcion ? `${item.descripcion} (${forma})` : forma;
    const total = item.cantidadTotal && item.unidadTotalId ? ` c.s.p. ${item.cantidadTotal} ${nombres.unidades.get(item.unidadTotalId) ?? ""}`.trimEnd() : "";
    return `${titulo} ×${item.cantidadUnidades}${total}: ${item.componentes.map((c) => resumirComponente(c, nombres)).join(" + ")}`;
  });
}
