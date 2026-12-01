/**
 * RCTA decrypter JSON -> shared receta draft (openspec/specs/importacion-receta-qr/spec.md).
 * Schema is tolerant (undocumented API); failures never echo patient data.
 */
import { z } from "zod";
import { esDiagnosticoCodigoValido, normalizarDiagnosticoCodigo } from "./receta";
import type {
  AdvertenciaParser,
  BorradorItem,
  BorradorMedico,
  BorradorPaciente,
  BorradorReceta,
  JurisdiccionMatriculaPdf,
  NombreSeparado,
} from "./borrador-receta";
import { colapsar, domicilioDesdeRenglon, parsearFechaDdMmAaaa } from "./texto-receta";
import { clasificarRenglonCuerpo, conItem, parsearCuerpo, RE_TOKEN_UNIDAD_DOSIS, separarBloquesCuerpo } from "./cuerpo-receta";
import { leerContactoMedico, urlVerificacionRcta } from "./receta-pdf-parser";
import { MENSAJES_LECTURA_QR, type CodigoErrorQr, type ResultadoLecturaQr } from "./receta-qr";

const texto = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((valor) => (valor === null || valor === undefined ? null : colapsar(String(valor)) || null));

const itemRctaSchema = z.looseObject({
  codDiagnostico: texto,
  diagnostico: texto,
  /** Raw string with "\n" preserved (unlike `texto`, which collapses whitespace). */
  prescripcion: z.string().nullish(),
  // Source data the import does not store (only checked for presence); any shape is tolerated.
  notas: z.unknown().optional(),
  codPractica: z.unknown().optional(),
  nroCUIR: z.unknown().optional(),
});

export const recetaRctaJsonSchema = z.looseObject({
  emisor: z.literal("RCTA"),
  /** String only: a JSON number would drop leading zeros. */
  numeroReceta: z.string().trim().regex(/^\d{10,}$/),
  /** dd/mm/aaaa, "Creada" on the PDF. */
  fechaConfeccion: texto,
  /** dd/mm/aaaa, "Vigencia desde" on the PDF. */
  fechaEmision: texto,
  codDiagnostico: texto,
  diagnostico: texto,
  practica: z.unknown().optional(),
  paciente: z
    .looseObject({
      tipoDoc: texto,
      nroDoc: texto,
      cuil: texto,
      sexo: texto,
      fechaNacimiento: texto,
      cobertura: z.looseObject({ numero: texto }).nullish(),
    })
    .nullish(),
  medico: z
    .looseObject({
      nombre: texto,
      apellido: texto,
      especialidad: texto,
      lugarAtencion: texto,
      telefono: texto,
      matricula: z.looseObject({ tipo: texto, numero: texto }).nullish(),
    })
    .nullish(),
  prescripcion: z.array(itemRctaSchema).min(1),
});

export type RecetaRctaJson = z.infer<typeof recetaRctaJsonSchema>;

function fallo(codigo: CodigoErrorQr): ResultadoLecturaQr {
  return { ok: false, codigo, mensaje: MENSAJES_LECTURA_QR[codigo] };
}

export function esObjetoVacio(valor: unknown): boolean {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor) && Object.keys(valor).length === 0;
}

const RE_FECHA_ISO = /^(\d{4}-\d{2}-\d{2})(?:T|$)/;

/** Rejects the "0001-01-01" sentinel and impossible calendar dates. */
export function fechaNacimientoIso(valor: string | null): string | null {
  const m = valor === null ? null : RE_FECHA_ISO.exec(valor);
  if (!m || m[1] === "0001-01-01") return null;
  const real = new Date(`${m[1]}T00:00:00Z`);
  return Number.isNaN(real.getTime()) || real.toISOString().slice(0, 10) !== m[1] ? null : m[1]!;
}

export function sexoDesdeCodigo(codigo: string | null): string | null {
  const c = codigo?.toUpperCase();
  return c === "F" ? "Femenino" : c === "M" ? "Masculino" : null;
}

export function normalizarCodigoDiagnostico(crudo: string): string | null {
  const codigo = normalizarDiagnosticoCodigo(crudo).replace(/\s+/g, "");
  if (esDiagnosticoCodigoValido(codigo)) return codigo;
  const conPunto = /^[A-Z][0-9]{2}[0-9A-Z]{1,4}$/.test(codigo) ? `${codigo.slice(0, 3)}.${codigo.slice(3)}` : codigo;
  return esDiagnosticoCodigoValido(conPunto) ? conPunto : null;
}

function jurisdiccionDesdeTipo(tipo: string | null): JurisdiccionMatriculaPdf | null {
  const t = tipo?.toUpperCase();
  return t === "MP" ? "PROVINCIAL" : t === "MN" ? "NACIONAL" : null;
}

export const soloDigitos = (valor: string | null): string | null => {
  const digitos = valor?.replace(/\D/g, "") ?? "";
  return digitos.length > 0 ? digitos : null;
};

/** RCTA anonymizes the paciente name; PDF import replaces this notice with the PDF's name. */
export const MENSAJE_QR_SIN_NOMBRE_PACIENTE = "El QR no incluye el nombre del paciente: escribilo para confirmar la importación.";

function mapearPaciente(json: RecetaRctaJson, advertencias: AdvertenciaParser[]): BorradorPaciente {
  const p = json.paciente;
  advertencias.push({ codigo: "DATO_FALTANTE", mensaje: MENSAJE_QR_SIN_NOMBRE_PACIENTE });
  return {
    nombre: null,
    dni: p?.tipoDoc === null || p?.tipoDoc === undefined || /^DNI$/i.test(p.tipoDoc) ? soloDigitos(p?.nroDoc ?? null) : null,
    cuil: soloDigitos(p?.cuil ?? null),
    sexo: sexoDesdeCodigo(p?.sexo ?? null),
    fechaNacimiento: fechaNacimientoIso(p?.fechaNacimiento ?? null),
    nroCredencial: p?.cobertura?.numero ?? null,
  };
}

function mapearMedico(json: RecetaRctaJson, advertencias: AdvertenciaParser[]): BorradorMedico {
  const m = json.medico;
  const faltante = (mensaje: string) => advertencias.push({ codigo: "DATO_FALTANTE", mensaje });

  let nombre: NombreSeparado | null = null;
  if (m?.nombre && m.apellido) nombre = { nombreCompleto: `${m.nombre} ${m.apellido}`, nombre: m.nombre, apellido: m.apellido, requiereConfirmacion: false };
  else faltante("No se encontró el nombre del médico.");

  const matricula = m?.matricula?.numero ?? null;
  const matriculaJurisdiccion = jurisdiccionDesdeTipo(m?.matricula?.tipo ?? null);
  if (matricula === null) faltante("No se encontró la matrícula del médico.");
  else if (matriculaJurisdiccion === null) faltante("No se reconoció el tipo de matrícula del médico (MP o MN): elegí la jurisdicción.");

  const contacto = m?.lugarAtencion ? leerContactoMedico(m.lugarAtencion) : null;
  return {
    nombre,
    especialidad: m?.especialidad ?? null,
    matricula,
    matriculaJurisdiccion,
    direccionRegistrada: contacto ? contacto.direccion : (m?.lugarAtencion ?? null),
    telefono: contacto?.telefono ?? m?.telefono ?? null,
    email: contacto?.email ?? null,
  };
}

type ItemRcta = RecetaRctaJson["prescripcion"][number];

function hayDato(valor: unknown): boolean {
  if (valor === null || valor === undefined) return false;
  if (typeof valor === "string") return valor.trim() !== "";
  if (Array.isArray(valor)) return valor.length > 0;
  return !esObjetoVacio(valor);
}

const sinViñeta = (linea: string): string => linea.replace(/^-(?:\s+|$)/, "");

/**
 * Leading lines without a dose unit before the first component are informational (not stored),
 * except item 1's first line, which is the patient's `domicilioPaciente` (no leading dash required in RCTA JSON).
 */
function mapearItem(
  item: ItemRcta,
  numero: number,
  total: number,
  avisados: Set<string>,
  advertencias: AdvertenciaParser[],
): { item: BorradorItem; domicilioPaciente: string | null } {
  const renglones = (item.prescripcion ?? "")
    .split(/\r\n|\r|\n/)
    .map((crudo) => {
      const linea = colapsar(crudo);
      return { linea, texto: sinViñeta(linea) };
    })
    .filter((renglon) => renglon.texto.length > 0);
  const lineas = renglones.map((renglon) => renglon.texto);
  const clases = lineas.map((linea) => clasificarRenglonCuerpo(linea).clase);
  const inicio = clases.includes("componente") ? clases.findIndex((clase) => clase !== "otro") : 0;
  const cuerpo: string[] = [];
  let domicilioPaciente: string | null = null;
  lineas.forEach((texto, i) => {
    if (i >= inicio || RE_TOKEN_UNIDAD_DOSIS.test(texto)) return void cuerpo.push(texto);
    if (numero === 1 && i === 0) {
      domicilioPaciente = domicilioDesdeRenglon(renglones[0]!.linea);
      avisados.add(texto);
      return;
    }
    if (avisados.has(texto)) return;
    avisados.add(texto);
    advertencias.push({ codigo: "RENGLON_INFORMATIVO", mensaje: `Texto al inicio de la receta (informativo, no se guarda): «${texto}»`, texto });
  });

  const parseado = parsearCuerpo(cuerpo);
  for (const a of parseado.advertencias) advertencias.push({ ...a, mensaje: conItem(a.mensaje, numero, total) });

  const avisar = (codigo: "DATO_FALTANTE" | "DATO_NO_IMPORTADO", mensaje: string) => advertencias.push({ codigo, mensaje: conItem(mensaje, numero, total) });
  if (parseado.item.componentes.length === 0) avisar("DATO_FALTANTE", "No se encontraron componentes con su dosis.");
  if (parseado.item.cantidadUnidades === null) avisar("DATO_FALTANTE", "No se encontró la cantidad de unidades (por ejemplo, «30 comprimidos»).");

  if (typeof item.notas === "string" && item.notas.trim() !== "") {
    const notas = colapsar(item.notas);
    avisar("DATO_NO_IMPORTADO", `La receta trae notas que no se importan: «${notas}».`);
  } else if (hayDato(item.notas)) avisar("DATO_NO_IMPORTADO", "La receta trae notas que no se importan.");
  if (hayDato(item.codPractica)) avisar("DATO_NO_IMPORTADO", "La receta trae un código de práctica que no se importa.");
  if (hayDato(item.nroCUIR)) avisar("DATO_NO_IMPORTADO", "La receta trae un número CUIR que no se importa.");
  return { item: parseado.item, domicilioPaciente };
}

/** Splits hand-typed separator lines into separate items; reports element-level unused fields only on the first block. */
function separarPorSeparadores(item: ItemRcta): ItemRcta[] {
  const bloques = separarBloquesCuerpo((item.prescripcion ?? "").split(/\r\n|\r|\n/));
  if (bloques.length <= 1) return [item];
  return bloques.map((bloque, i) => ({
    ...item,
    prescripcion: bloque.join("\n"),
    ...(i > 0 ? { notas: undefined, codPractica: undefined, nroCUIR: undefined } : {}),
  }));
}

/** Matches `diagnosticoDescripcion` limit in `importar-receta.ts`. */
const MAX_DIAGNOSTICO_DESCRIPCION = 2000;

/** Merged per field: top-level wins when non-empty, else first item's. */
function mapearDiagnostico(json: RecetaRctaJson, advertencias: AdvertenciaParser[]): Pick<BorradorReceta, "diagnosticoCodigo" | "diagnosticoDescripcion"> {
  const item = json.prescripcion[0]!;
  const codigoCrudo = json.codDiagnostico ?? item.codDiagnostico;
  const descripcion = json.diagnostico ?? item.diagnostico;
  const codigo = codigoCrudo === null ? null : normalizarCodigoDiagnostico(codigoCrudo);
  if (codigoCrudo !== null && codigo === null) {
    advertencias.push({
      codigo: "DATO_FALTANTE",
      mensaje: "El código de diagnóstico de la receta no tiene formato CIE-10: se conserva solo la descripción.",
    });
  }
  return { diagnosticoCodigo: codigo, diagnosticoDescripcion: descripcion?.slice(0, MAX_DIAGNOSTICO_DESCRIPCION) ?? null };
}

/** `urlVerificacion` is rebuilt from the validated `hash`, never taken from `json`. */
export function mapearRecetaRcta(json: unknown, hash: string): ResultadoLecturaQr {
  if (json === null || json === undefined || esObjetoVacio(json)) return fallo("QR_INVALIDO");
  const parseado = recetaRctaJsonSchema.safeParse(json);
  if (!parseado.success) return fallo("FORMATO_INESPERADO");

  const datos = parseado.data;
  const advertencias: AdvertenciaParser[] = [];

  const fechaPrescripcion = datos.fechaConfeccion === null ? null : parsearFechaDdMmAaaa(datos.fechaConfeccion);
  if (fechaPrescripcion === null) advertencias.push({ codigo: "DATO_FALTANTE", mensaje: "No se encontró la fecha de creación de la receta." });

  const paciente = mapearPaciente(datos, advertencias);
  const medico = mapearMedico(datos, advertencias);
  const diagnostico = mapearDiagnostico(datos, advertencias);
  const avisados = new Set<string>();
  // In order: the first item's domicilio joins the dedupe before the next items are read.
  const mapeados = datos.prescripcion.flatMap(separarPorSeparadores).map((item, i, todos) => mapearItem(item, i + 1, todos.length, avisados, advertencias));
  const items = mapeados.map((mapeado) => mapeado.item);
  if (hayDato(datos.practica)) advertencias.push({ codigo: "DATO_NO_IMPORTADO", mensaje: "La receta trae una práctica que no se importa." });

  return {
    ok: true,
    borrador: {
      emisor: "RCTA",
      nroRecetaEmisor: datos.numeroReceta,
      urlVerificacion: urlVerificacionRcta(hash),
      fechaPrescripcion,
      fechaValidaDesde: datos.fechaEmision === null ? null : parsearFechaDdMmAaaa(datos.fechaEmision),
      ...diagnostico,
      domicilioPaciente: mapeados[0]!.domicilioPaciente,
      paciente,
      medico,
      items,
    },
    advertencias,
  };
}

export const MENSAJE_PDF_SIN_NOMBRE_PACIENTE = "No se encontró el nombre del paciente en el PDF: escribilo para confirmar la importación.";

/** Replaces RCTA's anonymized-name notice with the PDF's name or missing-name notice (openspec/specs/importacion-receta-pdf/spec.md). */
export function conNombrePacienteDelPdf(
  lectura: { borrador: BorradorReceta; advertencias: AdvertenciaParser[] },
  nombre: NombreSeparado | null,
): { borrador: BorradorReceta; advertencias: AdvertenciaParser[] } {
  const advertencias = lectura.advertencias.filter((a) => a.mensaje !== MENSAJE_QR_SIN_NOMBRE_PACIENTE);
  if (nombre === null) advertencias.unshift({ codigo: "DATO_FALTANTE", mensaje: MENSAJE_PDF_SIN_NOMBRE_PACIENTE });
  return { borrador: { ...lectura.borrador, paciente: { ...lectura.borrador.paciente, nombre } }, advertencias };
}
