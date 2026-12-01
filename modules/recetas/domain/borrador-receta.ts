import type { FormaFarmaceutica } from "./receta";

/** PDF points, top-left origin with `y` growing downward (extraction layer converts from pdf.js/unpdf bottom-left origin). */
export interface TextItemLite {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LinkLite {
  uri: string;
}

export interface RecetaPdfInput {
  pages: TextItemLite[][];
  links: LinkLite[];
}

/** MISRX PDFs are read via QR API only, never from PDF text. */
export const CODIGOS_EMISOR = ["RCTA", "MISRX"] as const;
export type CodigoEmisor = (typeof CODIGOS_EMISOR)[number];

export type JurisdiccionMatriculaPdf = "NACIONAL" | "PROVINCIAL";

/** With 3+ words, last word is taken as apellido and `requiereConfirmacion` prompts the user to verify (spec "Separación de nombres"). */
export interface NombreSeparado {
  nombreCompleto: string;
  nombre: string;
  apellido: string;
  requiereConfirmacion: boolean;
}

export interface BorradorPaciente {
  nombre: NombreSeparado | null;
  dni: string | null;
  cuil: string | null;
  sexo: string | null;
  fechaNacimiento: string | null;
  nroCredencial: string | null;
}

export interface BorradorMedico {
  nombre: NombreSeparado | null;
  especialidad: string | null;
  matricula: string | null;
  matriculaJurisdiccion: JurisdiccionMatriculaPdf | null;
  direccionRegistrada: string | null;
  telefono: string | null;
  email: string | null;
}

export interface BorradorComponente {
  drogaTexto: string;
  cantidad: string;
  unidadTexto: string;
  /** Prescribed dose is always the full dose per unit (spec "Reglas del ítem"). */
  modoExpresion: "POR_DOSIS";
}

export interface BorradorItem {
  formaFarmaceutica: FormaFarmaceutica | null;
  /** Units to make, not prescribed count (e.g. 30 comprimidos at media dosis -> 60). */
  cantidadUnidades: number | null;
  /** "1" unless receta says media dosis / ½ dosis ("0.5", openspec/specs/ficha-tecnica/spec.md). */
  fraccionDosisPorUnidad: string;
  posologia: string | null;
  duracionTratamientoDias: number | null;
  componentes: BorradorComponente[];
}

export interface BorradorReceta {
  emisor: CodigoEmisor;
  nroRecetaEmisor: string;
  urlVerificacion: string | null;
  fechaPrescripcion: string | null;
  fechaValidaDesde: string | null;
  diagnosticoCodigo: string | null;
  diagnosticoDescripcion: string | null;
  /** Patient domicilio printed on receta (RCTA: "- " line after Rp./); never matched against or written to paciente. */
  domicilioPaciente: string | null;
  paciente: BorradorPaciente;
  medico: BorradorMedico;
  items: BorradorItem[];
}

/** `RENGLON_INFORMATIVO` and `DATO_NO_IMPORTADO` are QR-only; PDF never emits them. */
export type CodigoAdvertencia =
  | "RENGLON_NO_RECONOCIDO"
  | "UNIDADES_VS_DURACION"
  | "MAS_DE_UN_ITEM"
  | "DATO_FALTANTE"
  | "MATRICULA_DISTINTA"
  | "RENGLON_INFORMATIVO"
  | "DATO_NO_IMPORTADO";

export interface AdvertenciaParser {
  codigo: CodigoAdvertencia;
  mensaje: string;
  texto?: string;
}

export type CodigoErrorParser = "SIN_TEXTO" | "FORMATO_NO_RECONOCIDO" | "SIN_NRO_RECETA";

export interface ErrorParser {
  codigo: CodigoErrorParser;
  mensaje: string;
}

export type ResultadoParserReceta =
  | { ok: true; borrador: BorradorReceta; advertencias: AdvertenciaParser[] }
  | { ok: false; error: ErrorParser };

export const MENSAJES_ERROR_PARSER: Readonly<Record<CodigoErrorParser, string>> = {
  SIN_TEXTO: "El PDF no tiene texto legible (¿es una receta escaneada?). Solo se pueden importar recetas digitales.",
  FORMATO_NO_RECONOCIDO: "Formato de receta no reconocido.",
  SIN_NRO_RECETA: "No se encontró el número de receta del emisor, así que no se puede importar.",
};

export interface Segmento {
  texto: string;
  x: number;
  xFin: number;
}

export interface Renglon {
  pagina: number;
  y: number;
  texto: string;
  segmentos: Segmento[];
  items: TextItemLite[];
}
