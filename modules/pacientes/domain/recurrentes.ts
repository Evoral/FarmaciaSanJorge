/**
 * Pacientes recurrentes derivation (openspec/specs/pacientes-recurrentes/spec.md).
 * Health-adjacent data (Ley 25.326): never log or expose in internal URLs; `construirUrlWhatsapp` is the deliberate external `wa.me` exception.
 * Dates are calendar days in the tenant's time zone (`jornadaDe`), never server local time or UTC.
 */
import { dec } from "@/shared/decimal";
import { FORMA_FARMACEUTICA_LABELS } from "@/shared/labels/enum-labels";
import { inicioDeJornada, jornadaDe } from "@/shared/time/jornada";
import type { EstadoReceta, FormaFarmaceutica, ModoExpresion } from "@/modules/recetas/domain/receta";

export const OCURRENCIAS_MINIMAS = 2;

export const VENTANA_MESES = 12;

export const DIAS_ESTA_SEMANA = 7;

/** An overdue row older than this many intervals is dropped: the patient most likely stopped. */
export const FACTOR_DESCARTE_ATRASADO = 2;

export const PAGE_SIZE_RECURRENTES = 20;

/** Upper bound accepted by the use case; callers clamp to it. */
export const PAGE_MAX_RECURRENTES = 100_000;

const MS_POR_DIA = 86_400_000;

export const VENTANAS_RECURRENTES = ["proximos", "todos"] as const;
/** `proximos` (default) = ATRASADO + ESTA_SEMANA; `todos` also shows MAS_ADELANTE. */
export type VentanaRecurrentes = (typeof VENTANAS_RECURRENTES)[number];

export type EstadoRecurrente = "ATRASADO" | "ESTA_SEMANA" | "MAS_ADELANTE";

export const ESTADO_RECURRENTE_LABELS: Readonly<Record<EstadoRecurrente, string>> = {
  ATRASADO: "Atrasado",
  ESTA_SEMANA: "Esta semana",
  MAS_ADELANTE: "Más adelante",
};

export type MotivoSinWhatsapp = "SIN_CONSENTIMIENTO" | "SIN_TELEFONO" | "TELEFONO_INVALIDO";

export const MOTIVO_SIN_WHATSAPP_LABELS: Readonly<Record<MotivoSinWhatsapp, string>> = {
  SIN_CONSENTIMIENTO: "Sin consentimiento",
  SIN_TELEFONO: "Sin teléfono",
  TELEFONO_INVALIDO: "Teléfono inválido",
};

export interface ComponenteRecurrenteCrudo {
  drogaId: string;
  drogaNombre: string;
  /** Decimal string; `null` for c.s. / c.s.p. components without a quantity. */
  cantidad: string | null;
  unidadMedidaId: string;
  unidadSimbolo: string;
  modoExpresion: ModoExpresion;
}

export interface PacienteRecurrenteCrudo {
  id: string;
  nombre: string;
  apellido: string;
  telefono: string | null;
  aceptaRecordatoriosWhatsapp: boolean;
  fechaBaja: Date | null;
}

export interface ItemRecurrenteCrudo {
  id: string;
  descripcion: string | null;
  formaFarmaceutica: FormaFarmaceutica;
  duracionTratamientoDias: number | null;
  componentes: ComponenteRecurrenteCrudo[];
  receta: { id: string; fechaIngreso: Date; estado: EstadoReceta };
  paciente: PacienteRecurrenteCrudo;
}

export interface RecurrentesCrudos {
  zonaHoraria: string;
  farmaciaNombre: string;
  items: ItemRecurrenteCrudo[];
}

export interface RecurrenteFila {
  clave: string;
  paciente: PacienteRecurrenteCrudo;
  quePide: string;
  quePideEnMensaje: string;
  veces: number;
  intervaloDias: number;
  ultimoPedido: Date;
  /** Calendar day stored as UTC midnight in the tenant's zone (format in UTC, like a Postgres `date`). */
  proximaFecha: Date;
  diasHastaProxima: number;
  estado: EstadoRecurrente;
}

function numeroDeDia(jornada: string): number {
  const [anio, mes, dia] = jornada.split("-").map(Number);
  return Date.UTC(anio!, mes! - 1, dia!) / MS_POR_DIA;
}

function diaDe(instante: Date, zonaHoraria: string): number {
  return numeroDeDia(jornadaDe(instante, zonaHoraria));
}

export function restarMeses(jornada: string, meses: number): string {
  const [anio, mes, dia] = jornada.split("-").map(Number);
  const total = anio! * 12 + (mes! - 1) - meses;
  const nuevoAnio = Math.floor(total / 12);
  const nuevoMes = total - nuevoAnio * 12;
  const ultimoDia = new Date(Date.UTC(nuevoAnio, nuevoMes + 1, 0)).getUTCDate();
  const nuevoDia = Math.min(dia!, ultimoDia);
  return `${String(nuevoAnio).padStart(4, "0")}-${String(nuevoMes + 1).padStart(2, "0")}-${String(nuevoDia).padStart(2, "0")}`;
}

export function inicioVentanaRecurrentes(ahora: Date, zonaHoraria: string): Date {
  return inicioDeJornada(restarMeses(jornadaDe(ahora, zonaHoraria), VENTANA_MESES), zonaHoraria);
}

/**
 * Canonical formula key (openspec/specs/pacientes-recurrentes/spec.md): ignores component order,
 * `descripcion`, and `cantidadUnidades`, normalizes numeric scale (`0.50` == `0.5`), and preserves duplicates (multiset).
 */
export function firmaFormula(item: Pick<ItemRecurrenteCrudo, "formaFarmaceutica" | "componentes">): string {
  const partes = item.componentes
    .map((c) => [c.drogaId, c.cantidad === null ? "-" : dec(c.cantidad).toFixed(), c.unidadMedidaId, c.modoExpresion].join(":"))
    .sort();
  return `${item.formaFarmaceutica}|${partes.join("|")}`;
}

export function mediana(valores: readonly number[]): number {
  const ordenados = [...valores].sort((a, b) => a - b);
  const medio = Math.floor(ordenados.length / 2);
  return ordenados.length % 2 === 1 ? ordenados[medio]! : (ordenados[medio - 1]! + ordenados[medio]!) / 2;
}

/** Median gap in whole days; with exactly 2 recetas and a positive `duracionTratamientoDias` on the latest, uses the prescriber's period instead. */
export function intervaloTipicoDias(dias: readonly number[], duracionTratamientoDiasUltima: number | null): number {
  if (dias.length === 2 && duracionTratamientoDiasUltima !== null && duracionTratamientoDiasUltima > 0) return duracionTratamientoDiasUltima;
  const saltos: number[] = [];
  for (let i = 1; i < dias.length; i += 1) saltos.push(dias[i]! - dias[i - 1]!);
  return Math.round(mediana(saltos));
}

export function estadoRecurrente(diasHastaProxima: number): EstadoRecurrente {
  if (diasHastaProxima < 0) return "ATRASADO";
  if (diasHastaProxima <= DIAS_ESTA_SEMANA) return "ESTA_SEMANA";
  return "MAS_ADELANTE";
}

export function esAtrasoDescartable(diasHastaProxima: number, intervaloDias: number): boolean {
  return diasHastaProxima < 0 && -diasHastaProxima > FACTOR_DESCARTE_ATRASADO * intervaloDias;
}

function formatearCantidad(valor: string): string {
  return dec(valor).toFixed().replace(".", ",");
}

function textoComponente(c: ComponenteRecurrenteCrudo): string {
  const cantidad = c.cantidad === null ? "" : `${formatearCantidad(c.cantidad)} ${c.unidadSimbolo}`.trim();
  switch (c.modoExpresion) {
    case "CS":
      return `${c.drogaNombre} c.s.`;
    case "CSP":
      return `${c.drogaNombre} c.s.p.${cantidad ? ` ${cantidad}` : ""}`;
    case "POR_DOSIS":
      return `${c.drogaNombre} ${cantidad} por dosis`.replace(/\s+/g, " ").trim();
    default:
      return `${c.drogaNombre} ${cantidad}`.trim();
  }
}

/** Capped because free-text descripcion is embedded in the WhatsApp message/URL. */
export const MAX_DESCRIPCION_CARACTERES = 120;

export function acotarTexto(texto: string, max: number): string {
  const caracteres = Array.from(texto);
  if (caracteres.length <= max) return texto;
  return `${caracteres.slice(0, max - 1).join("").trimEnd()}…`;
}

/** Lowercases the leading forma in `textoMensaje` so it reads naturally inside "...tu preparado de ...". */
export function describirQuePide(item: Pick<ItemRecurrenteCrudo, "descripcion" | "formaFarmaceutica" | "componentes">): { texto: string; textoMensaje: string } {
  const descripcion = item.descripcion?.trim();
  if (descripcion) {
    const acotada = acotarTexto(descripcion, MAX_DESCRIPCION_CARACTERES);
    return { texto: acotada, textoMensaje: acotada };
  }

  const forma = FORMA_FARMACEUTICA_LABELS[item.formaFarmaceutica] ?? item.formaFarmaceutica;
  const drogas = item.componentes.map(textoComponente).join(", ");
  const detalle = drogas ? ` de ${drogas}` : "";
  return { texto: `${forma}${detalle}`, textoMensaje: `${forma.toLowerCase()}${detalle}` };
}

interface GrupoFormula {
  paciente: PacienteRecurrenteCrudo;
  /** One item per distinct receta so repeating a fórmula in one receta counts once. */
  porReceta: Map<string, ItemRecurrenteCrudo>;
}

function ocurrenciasOrdenadas(grupo: GrupoFormula): ItemRecurrenteCrudo[] {
  return [...grupo.porReceta.values()].sort((a, b) => a.receta.fechaIngreso.getTime() - b.receta.fechaIngreso.getTime() || a.receta.id.localeCompare(b.receta.id));
}

function colapsarPorDia(ordenadas: readonly ItemRecurrenteCrudo[], zonaHoraria: string): { dia: number; item: ItemRecurrenteCrudo }[] {
  const porDia = new Map<number, ItemRecurrenteCrudo>();
  for (const item of ordenadas) porDia.set(diaDe(item.receta.fechaIngreso, zonaHoraria), item);
  return [...porDia].map(([dia, item]) => ({ dia, item })).sort((a, b) => a.dia - b.dia);
}

/**
 * Detects recurrent (paciente, fórmula) pairs. Same-day recetas collapse to one occurrence
 * before counting `veces` and gaps so a duplicate entry cannot pull the median interval down.
 */
export function calcularRecurrentes(items: readonly ItemRecurrenteCrudo[], zonaHoraria: string, ahora: Date): RecurrenteFila[] {
  const grupos = new Map<string, GrupoFormula>();
  // Items sorted by id so "the item of a receta" is deterministic when a receta repeats a fórmula.
  const ordenados = [...items].sort((a, b) => a.id.localeCompare(b.id));
  for (const item of ordenados) {
    // Only ANULADA is skipped; RETIRO_VENCIDO still counts as treatment history (openspec/specs/retiro-vencido/spec.md).
    if (item.receta.estado === "ANULADA" || item.paciente.fechaBaja !== null) continue;
    const clave = `${item.paciente.id}\u0000${firmaFormula(item)}`;
    const grupo = grupos.get(clave);
    if (!grupo) grupos.set(clave, { paciente: item.paciente, porReceta: new Map([[item.receta.id, item]]) });
    else if (!grupo.porReceta.has(item.receta.id)) grupo.porReceta.set(item.receta.id, item);
  }

  const hoy = diaDe(ahora, zonaHoraria);
  const filas: RecurrenteFila[] = [];
  for (const grupo of grupos.values()) {
    if (grupo.porReceta.size < OCURRENCIAS_MINIMAS) continue;

    const ocurrencias = colapsarPorDia(ocurrenciasOrdenadas(grupo), zonaHoraria);
    if (ocurrencias.length < OCURRENCIAS_MINIMAS) continue;
    const ultima = ocurrencias[ocurrencias.length - 1]!.item;
    const dias = ocurrencias.map((o) => o.dia);
    // Distinct days make every gap >= 1, so the interval is always >= 1 day.
    const intervaloDias = intervaloTipicoDias(dias, ultima.duracionTratamientoDias);

    const proximoDia = dias[dias.length - 1]! + intervaloDias;
    const diasHastaProxima = proximoDia - hoy;
    if (esAtrasoDescartable(diasHastaProxima, intervaloDias)) continue;

    const { texto, textoMensaje } = describirQuePide(ultima);
    filas.push({
      clave: `${grupo.paciente.id}:${ultima.id}`,
      paciente: grupo.paciente,
      quePide: texto,
      quePideEnMensaje: textoMensaje,
      veces: ocurrencias.length,
      intervaloDias,
      ultimoPedido: ultima.receta.fechaIngreso,
      proximaFecha: new Date(proximoDia * MS_POR_DIA),
      diasHastaProxima,
      estado: estadoRecurrente(diasHastaProxima),
    });
  }

  return filas.sort(compararRecurrentes);
}

/** Stable sort order so pagination stays deterministic across renders. */
export function compararRecurrentes(a: RecurrenteFila, b: RecurrenteFila): number {
  return (
    a.proximaFecha.getTime() - b.proximaFecha.getTime() ||
    a.paciente.apellido.localeCompare(b.paciente.apellido, "es") ||
    a.paciente.nombre.localeCompare(b.paciente.nombre, "es") ||
    (a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : 0)
  );
}

export function filtrarPorVentana<T extends Pick<RecurrenteFila, "estado">>(filas: readonly T[], ventana: VentanaRecurrentes): T[] {
  return ventana === "todos" ? [...filas] : filas.filter((f) => f.estado !== "MAS_ADELANTE");
}

const AREA_ARGENTINA = /^(11\d{8}|[23]\d{9})$/;

const EXTENSION = /\s*(int|interno|ext|anexo|x|#)\.?\s*\d+\s*$/i;

/** Strips Argentine mobile prefix "15" from 12-digit numbers; returns null if area-code length (2/3/4 digits) is ambiguous. */
function sinPrefijo15(digitos12: string): string | null {
  const candidatos: string[] = [];
  const quitarEn = (i: number) => digitos12.slice(0, i) + digitos12.slice(i + 2);
  if (digitos12.startsWith("11") && digitos12.slice(2, 4) === "15") candidatos.push(quitarEn(2));
  if (/^[23]\d{2}/.test(digitos12) && digitos12.slice(3, 5) === "15") candidatos.push(quitarEn(3));
  if (/^[23]\d{3}/.test(digitos12) && digitos12.slice(4, 6) === "15") candidatos.push(quitarEn(4));
  return candidatos.length === 1 ? candidatos[0]! : null;
}

/**
 * Normalizes to Argentine WhatsApp format (`549` + 10 digits) or `null` on any ambiguity (e.g. multiple numbers,
 * missing area code) to avoid messaging a stranger. Landlines without 9/15 rely on consent + human review before sending.
 */
export function normalizarTelefonoWhatsappAR(telefono: string | null | undefined): string | null {
  if (!telefono || telefono.trim() === "") return null;
  const sinExtension = telefono.trim().replace(EXTENSION, "");
  let digitos = sinExtension.replace(/\D/g, "");
  const conPrefijoInternacional = sinExtension.startsWith("+") || digitos.startsWith("00");

  if (digitos.startsWith("00")) digitos = digitos.slice(2);
  if (conPrefijoInternacional) {
    if (!digitos.startsWith("54")) return null;
    digitos = digitos.slice(2);
  } else if (digitos.startsWith("54")) {
    digitos = digitos.slice(2);
  }

  if (digitos.startsWith("9")) digitos = digitos.slice(1);
  if (digitos.startsWith("0")) digitos = digitos.slice(1);

  let nacional: string | null = null;
  if (digitos.length === 10) nacional = digitos;
  else if (digitos.length === 12) nacional = sinPrefijo15(digitos);

  if (nacional === null || !AREA_ARGENTINA.test(nacional)) return null;
  return `549${nacional}`;
}

export type DisponibilidadWhatsapp = { disponible: true; telefono: string } | { disponible: false; motivo: MotivoSinWhatsapp };

/** Checks consent first (without opt-in, phone validity is irrelevant), then missing or invalid phone. */
export function evaluarWhatsapp(aceptaRecordatorios: boolean, telefono: string | null): DisponibilidadWhatsapp {
  if (!aceptaRecordatorios) return { disponible: false, motivo: "SIN_CONSENTIMIENTO" };
  if (telefono === null || telefono.trim() === "") return { disponible: false, motivo: "SIN_TELEFONO" };
  const normalizado = normalizarTelefonoWhatsappAR(telefono);
  if (normalizado === null) return { disponible: false, motivo: "TELEFONO_INVALIDO" };
  return { disponible: true, telefono: normalizado };
}

/** Reminder text for human review before sending (openspec/specs/pacientes-recurrentes/spec.md). */
export function construirMensajeRecordatorio(datos: { nombre: string; farmacia: string; formula: string }): string {
  const nombre = datos.nombre.trim().replace(/\s+/g, " ");
  const formula = datos.formula.trim();
  const cierreFormula = formula.endsWith(".") ? "" : ".";
  return `Hola ${nombre}, te escribimos de ${datos.farmacia}. Se acerca la fecha de tu preparado de ${formula}${cierreFormula} ¿Querés que lo preparemos? Respondé este mensaje y lo coordinamos.`;
}

/**
 * PRIVACY: unlike internal hrefs, `wa.me` carries phone and patient first name by design as an external link
 * opened in a new tab for sessions with `pacientes.gestionar`; never log or store it.
 */
export function construirUrlWhatsapp(telefonoNormalizado: string, mensaje: string): string {
  return `https://wa.me/${telefonoNormalizado}?text=${encodeURIComponent(mensaje)}`;
}
