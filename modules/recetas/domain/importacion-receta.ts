/**
 * Pure matching/completion rules for receta imports (openspec/specs/importacion-receta-pdf/spec.md).
 * Exact normalized matching only (never fuzzy); existing paciente/médico only fill empty fields without overwriting.
 */
import { normalizarTexto } from "./normalizar";
import type { AdvertenciaParser, BorradorReceta } from "./receta-pdf-parser";

export const CAMPOS_PACIENTE_IMPORTABLES = ["dni", "cuil", "sexo", "fechaNacimiento", "nroCredencial"] as const;
export type CampoPacienteImportable = (typeof CAMPOS_PACIENTE_IMPORTABLES)[number];

export const CAMPOS_MEDICO_IMPORTABLES = ["especialidad", "telefono", "direccionRegistrada", "email"] as const;
export type CampoMedicoImportable = (typeof CAMPOS_MEDICO_IMPORTABLES)[number];

export const ETIQUETAS_CAMPOS_IMPORTABLES: Readonly<Record<CampoPacienteImportable | CampoMedicoImportable | "nombre", string>> = {
  dni: "DNI",
  cuil: "CUIL",
  sexo: "Sexo",
  fechaNacimiento: "Fecha de nacimiento",
  nroCredencial: "Nº de credencial",
  especialidad: "Especialidad",
  telefono: "Teléfono",
  direccionRegistrada: "Dirección",
  email: "Email",
  nombre: "Nombre y apellido",
};

export interface DiferenciaDato {
  campo: CampoPacienteImportable | CampoMedicoImportable | "nombre";
  actual: string;
  pdf: string;
}

export interface Completado<C extends string> {
  completar: C[];
  diferencias: DiferenciaDato[];
}

function vacio(valor: string | null | undefined): boolean {
  return valor === null || valor === undefined || valor.trim().length === 0;
}

export function calcularCompletado<C extends CampoPacienteImportable | CampoMedicoImportable>(
  campos: readonly C[],
  actual: Readonly<Record<C, string | null>>,
  pdf: Readonly<Record<C, string | null>>,
): Completado<C> {
  const completar: C[] = [];
  const diferencias: DiferenciaDato[] = [];
  for (const campo of campos) {
    const valorPdf = pdf[campo];
    if (vacio(valorPdf)) continue;
    const valorActual = actual[campo];
    if (vacio(valorActual)) completar.push(campo);
    else if (normalizarTexto(valorActual!) !== normalizarTexto(valorPdf!)) diferencias.push({ campo, actual: valorActual!, pdf: valorPdf! });
  }
  return { completar, diferencias };
}

/** The existing full name vs. the PDF's, compared as a whole (a 3+ word split may differ while the name is the same). */
export function diferenciaDeNombre(actual: { nombre: string; apellido: string }, nombreCompletoPdf: string | null): DiferenciaDato | null {
  if (vacio(nombreCompletoPdf)) return null;
  const completoActual = `${actual.nombre} ${actual.apellido}`;
  return normalizarTexto(completoActual) === normalizarTexto(nombreCompletoPdf!) ? null : { campo: "nombre", actual: completoActual, pdf: nombreCompletoPdf! };
}

export function valoresACompletar<C extends string>(completar: readonly C[], pdf: Readonly<Record<C, string | null>>): Partial<Record<C, string>> {
  const valores: Partial<Record<C, string>> = {};
  for (const campo of completar) {
    const valor = pdf[campo];
    if (!vacio(valor)) valores[campo] = valor!.trim();
  }
  return valores;
}

export interface AliasDroga {
  aliasNormalizado: string;
  drogaId: string;
  id?: string;
  texto?: string;
}

export interface DrogaCandidata {
  id: string;
  nombre: string;
  seDosificaEnUi?: boolean;
}

export type ViaMatchDroga = "ALIAS" | "NOMBRE";

export interface MatchDroga {
  drogaId: string;
  via: ViaMatchDroga;
  aliasId?: string;
  sinonimo?: string;
}

/** Strips trailing punctuation for matching only; catalog names and synonyms keep plain normalization. */
export function normalizarTextoDroga(texto: string): string {
  return normalizarTexto(texto).replace(/[\s.,;:]+$/u, "");
}

/** Spec order: remembered alias first, then droga name (caller must filter to vigente drogas). */
export function resolverDroga(texto: string, aliases: readonly AliasDroga[], drogas: readonly DrogaCandidata[]): MatchDroga | null {
  const buscado = normalizarTextoDroga(texto);
  if (buscado.length === 0) return null;
  const porAlias = aliases.find((a) => a.aliasNormalizado === buscado);
  if (porAlias) return { drogaId: porAlias.drogaId, via: "ALIAS", aliasId: porAlias.id, sinonimo: porAlias.texto };
  const porNombre = drogas.find((d) => normalizarTexto(d.nombre) === buscado);
  return porNombre ? { drogaId: porNombre.id, via: "NOMBRE" } : null;
}

export interface UnidadCandidata {
  id: string;
  codigo: string;
  simbolo: string;
}

const ALIAS_UNIDADES: Readonly<Record<string, string>> = {
  ui: "UNIDAD_INTERNACIONAL",
  "u.i.": "UNIDAD_INTERNACIONAL",
  "ui.": "UNIDAD_INTERNACIONAL",
};

export function resolverUnidad(texto: string, unidades: readonly UnidadCandidata[]): UnidadCandidata | null {
  const buscado = normalizarTexto(texto);
  if (buscado.length === 0) return null;
  const aliasCodigo = ALIAS_UNIDADES[buscado];
  if (aliasCodigo) {
    const porAlias = unidades.find((u) => u.codigo === aliasCodigo);
    if (porAlias) return porAlias;
  }
  return unidades.find((u) => normalizarTexto(u.simbolo) === buscado) ?? unidades.find((u) => normalizarTexto(u.codigo) === buscado) ?? null;
}

export type CodigoAdvertenciaImportacion =
  | AdvertenciaParser["codigo"]
  | "PACIENTE_DADO_DE_BAJA"
  | "DIFERENCIA_DATOS"
  | "DROGA_SIN_MATCH"
  | "UNIDAD_SIN_MATCH"
  | "AVISOS_OMITIDOS";

export interface AdvertenciaImportacion {
  codigo: CodigoAdvertenciaImportacion;
  mensaje: string;
  texto?: string;
}

export type SeveridadAdvertencia = "advertencia" | "informativa";

/** Exhaustive on purpose: a new notice code does not compile until its severity is chosen. */
export const SEVERIDAD_ADVERTENCIA: Readonly<Record<CodigoAdvertenciaImportacion, SeveridadAdvertencia>> = {
  RENGLON_NO_RECONOCIDO: "advertencia",
  UNIDADES_VS_DURACION: "advertencia",
  MAS_DE_UN_ITEM: "advertencia",
  DATO_FALTANTE: "advertencia",
  MATRICULA_DISTINTA: "advertencia",
  RENGLON_INFORMATIVO: "informativa",
  DATO_NO_IMPORTADO: "advertencia",
  PACIENTE_DADO_DE_BAJA: "advertencia",
  DIFERENCIA_DATOS: "advertencia",
  DROGA_SIN_MATCH: "advertencia",
  UNIDAD_SIN_MATCH: "advertencia",
  AVISOS_OMITIDOS: "advertencia",
};

export function separarPorSeveridad<A extends AdvertenciaImportacion>(lista: readonly A[]): { advertencias: A[]; informativas: A[] } {
  const advertencias: A[] = [];
  const informativas: A[] = [];
  for (const a of lista) (SEVERIDAD_ADVERTENCIA[a.codigo] === "informativa" ? informativas : advertencias).push(a);
  return { advertencias, informativas };
}

/** Cap per echoed fragment or `texto` so truncation preserves closing quotes and item suffixes. */
export const MAX_CARACTERES_AVISO = 200;
/** Final cap on `mensaje` (room for two truncated `«…»` fragments plus fixed wording). */
export const MAX_CARACTERES_MENSAJE = 600;
export const MAX_AVISOS_VISTA_PREVIA = 50;
export const MENSAJE_AVISOS_OMITIDOS = "Hay más avisos que no se muestran.";

/** Actionable match-step notices survive overflow first. */
const CODIGOS_ACCIONABLES: ReadonlySet<CodigoAdvertenciaImportacion> = new Set(["PACIENTE_DADO_DE_BAJA", "DIFERENCIA_DATOS", "DROGA_SIN_MATCH", "UNIDAD_SIN_MATCH"]);

const prioridadAviso = (codigo: CodigoAdvertenciaImportacion): 0 | 1 | 2 =>
  CODIGOS_ACCIONABLES.has(codigo) ? 0 : SEVERIDAD_ADVERTENCIA[codigo] === "informativa" ? 2 : 1;

/** Cut to `max` code points so surrogate pairs (e.g. emojis) are never split. */
function acotarA(texto: string, max: number): string {
  if (texto.length <= max) return texto; // UTF-16 units >= code points: it cannot be over the cap
  const puntos = Array.from(texto);
  return puntos.length > max ? `${puntos.slice(0, max).join("")}…` : texto;
}

const acotarTexto = (texto: string): string => acotarA(texto, MAX_CARACTERES_AVISO);

/** Truncate `texto` first (in case it contains `»`), then any remaining `«…»` fragments. */
function acotarEcos(mensaje: string, texto: string | undefined): string {
  const conTexto = texto !== undefined && texto.length > 0 ? mensaje.split(texto).join(acotarTexto(texto)) : mensaje;
  return conTexto.replace(/«[^»]*»/g, (cita) => {
    const interior = cita.slice(1, -1);
    const corto = acotarTexto(interior);
    return corto === interior ? cita : `«${corto}»`;
  });
}

/** Bounds echoed untrusted receta text and total notice count once all stages finish, preserving original order. */
export function acotarAvisos(lista: readonly AdvertenciaImportacion[]): AdvertenciaImportacion[] {
  const acotadas = lista.map((a) => {
    const mensaje = acotarA(acotarEcos(a.mensaje, a.texto), MAX_CARACTERES_MENSAJE);
    return a.texto === undefined ? { ...a, mensaje } : { ...a, mensaje, texto: acotarTexto(a.texto) };
  });
  if (acotadas.length <= MAX_AVISOS_VISTA_PREVIA) return acotadas;

  const porPrioridad = acotadas.map((a, i) => ({ i, prioridad: prioridadAviso(a.codigo) })).sort((x, y) => x.prioridad - y.prioridad || x.i - y.i);
  const conservadas = new Set(porPrioridad.slice(0, MAX_AVISOS_VISTA_PREVIA - 1).map((p) => p.i));
  return [...acotadas.filter((_, i) => conservadas.has(i)), { codigo: "AVISOS_OMITIDOS", mensaje: MENSAJE_AVISOS_OMITIDOS }];
}

export const FUENTES_IMPORTACION = ["PDF", "QR"] as const;
export type FuenteImportacion = (typeof FUENTES_IMPORTACION)[number];

export interface PersonaExistente {
  id: string;
  nombre: string;
  apellido: string;
}

export interface PacienteVistaPrevia extends Completado<CampoPacienteImportable> {
  /** `null` -> alta on confirmation; its domicilios prefill the receta (openspec/specs/domicilios/spec.md). */
  existente: (PersonaExistente & { dadoDeBaja: boolean; domicilio: string | null; domicilioEntrega: string | null }) | null;
}

export interface MedicoVistaPrevia extends Completado<CampoMedicoImportable> {
  existente: (PersonaExistente & { matricula: string }) | null;
}

export interface ComponenteVistaPrevia {
  drogaId: string | null;
  drogaNombre: string | null;
  via: ViaMatchDroga | null;
  drogaAliasId: string | null;
  sinonimo: string | null;
  unidadMedidaId: string | null;
  seDosificaEnUi?: boolean;
}

export interface VistaPreviaImportacion {
  fuente: FuenteImportacion;
  borrador: BorradorReceta;
  advertencias: AdvertenciaImportacion[];
  paciente: PacienteVistaPrevia;
  medico: MedicoVistaPrevia;
  componentes: ComponenteVistaPrevia[][];
}

export const MENSAJE_PACIENTE_DADO_DE_BAJA =
  "El paciente de la receta está dado de baja. Reactivalo desde Catálogos › Pacientes para poder importar la receta (no se reactiva solo).";

export function mensajeRecetaYaImportada(numeroInterno: string): string {
  return `Esta receta ya fue cargada (receta interna Nº ${numeroInterno}).`;
}

export const MENSAJE_CAMBIOS_DESDE_LECTURA = "Los datos cambiaron desde que se leyó la receta. Volvé a leerla.";

export function advertenciasDeDiferencias(quien: "paciente" | "médico", diferencias: readonly DiferenciaDato[]): AdvertenciaImportacion[] {
  return diferencias.map((d) => ({
    codigo: "DIFERENCIA_DATOS" as const,
    mensaje: `${ETIQUETAS_CAMPOS_IMPORTABLES[d.campo]} del ${quien}: la receta dice «${d.pdf}», el sistema tiene «${d.actual}». Se conserva el del sistema.`,
  }));
}
