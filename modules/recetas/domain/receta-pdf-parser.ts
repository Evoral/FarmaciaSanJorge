/**
 * Pure digital receta PDF parser (openspec/specs/importacion-receta-pdf/spec.md).
 * Expects positioned text items in top-left origin coordinates and link URIs; does not match against catalog.
 */
import type {
  AdvertenciaParser,
  BorradorItem,
  BorradorMedico,
  BorradorPaciente,
  CodigoEmisor,
  JurisdiccionMatriculaPdf,
  LinkLite,
  NombreSeparado,
  RecetaPdfInput,
  Renglon,
  ResultadoParserReceta,
  TextItemLite,
} from "./borrador-receta";
import { MENSAJES_ERROR_PARSER } from "./borrador-receta";
import { agruparRenglones, colapsar, domicilioDesdeRenglon, parsearFechaDdMmAaaa, RE_GUION_INICIAL, separarNombre } from "./texto-receta";
import { conItem, parsearCuerpo, RE_TOKEN_UNIDAD_DOSIS, separarBloquesCuerpo } from "./cuerpo-receta";

export interface ContextoParser {
  renglones: Renglon[];
  links: readonly LinkLite[];
}

export interface EstrategiaEmisor {
  codigo: CodigoEmisor;
  detectar(ctx: ContextoParser): boolean;
  parsear(ctx: ContextoParser): ResultadoParserReceta;
}

const RE_REGISTRO_EMISOR = /\bRL-\d{4}-\d{9}\b/;
const RE_CONTACTO_MEDICO = /^(.+?)\s+Tel[ée]fono:?\s*([\d\s()+-]*\d)/i;

export function separarContactoMedico(texto: string): { direccion: string; telefono: string } | null {
  const m = RE_CONTACTO_MEDICO.exec(texto);
  return m ? { direccion: colapsar(m[1]!), telefono: colapsar(m[2]!) } : null;
}

const RE_EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
const RE_SOLO_TELEFONO = /^[\d\s()+-]*\d$/;
const RE_SEPARADORES_EXTREMOS = /^[\s/|,;-]+|[\s/|,;-]+$/g;

export interface ContactoMedico {
  direccion: string | null;
  telefono: string | null;
  email: string | null;
}

/** Parses `<dirección> Teléfono <número>` or `<email>/<teléfono>`; `null` if neither is present. */
export function leerContactoMedico(texto: string): ContactoMedico | null {
  const email = RE_EMAIL.exec(texto)?.[0] ?? null;
  if (email === null) {
    const contacto = separarContactoMedico(texto);
    return contacto ? { ...contacto, email: null } : null;
  }
  const resto = colapsar(texto.replace(email, " ").replace(RE_SEPARADORES_EXTREMOS, ""));
  const conEtiqueta = resto ? separarContactoMedico(resto) : null;
  if (conEtiqueta) return { ...conEtiqueta, email };
  const esTelefono = RE_SOLO_TELEFONO.test(resto) && resto.replace(/\D/g, "").length >= 6;
  return { direccion: esTelefono || !resto ? null : resto, telefono: esTelefono ? resto : null, email };
}

function esLinkDe(uri: string, host: string, prefijoPath: string): boolean {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  const hostname = url.hostname.toLowerCase();
  return (hostname === host || hostname.endsWith(`.${host}`)) && url.pathname.startsWith(prefijoPath);
}

function primerMatch(textos: Iterable<string>, re: RegExp): RegExpExecArray | null {
  for (const texto of textos) {
    const m = re.exec(texto);
    if (m) return m;
  }
  return null;
}

function* segmentosDe(renglones: readonly Renglon[]): Generator<string> {
  for (const r of renglones) for (const s of r.segmentos) yield s.texto;
}

function* textosDe(renglones: readonly Renglon[]): Generator<string> {
  for (const r of renglones) yield r.texto;
}

const RCTA_HOST = "verumrp.com.ar";
const RCTA_PATH = "/prescripcion/";

/** Re-checked on confirmation so only the emisor's own verification URL is stored and rendered. */
export function esUrlVerificacionDeEmisor(emisor: CodigoEmisor, uri: string): boolean {
  switch (emisor) {
    case "RCTA":
      return esLinkDe(uri, RCTA_HOST, RCTA_PATH);
    case "MISRX":
      return esLinkDe(uri, MISRX_HOST, MISRX_PATH);
  }
}

export const MISRX_HOST = "misrx.com.ar";
const MISRX_PATH = "/prestacion";

export function urlVerificacionMisrx(token: string): string {
  return `https://${MISRX_HOST}${MISRX_PATH}?token=${token}`;
}

export function urlVerificacionRcta(hash: string): string {
  return `https://${RCTA_HOST}${RCTA_PATH}${hash}`;
}

const RCTA_REGISTROS: readonly string[] = ["RL-2024-100292307"];

const RE_RP = /^Rp\.?\/?\s*(.*)$/i;
const RE_DIAGNOSTICO = /^Diagn[óo]stico:?\s*(.*)$/i;
const RE_DIAGNOSTICO_CODIGO = /^([A-Z][0-9]{2}(?:\.[0-9A-Z]{1,4})?)\s*-\s*(.+)$/;
const RE_FIN_CUERPO = /^(FIRMA Y SELLO|Este documento ha sido firmado|Dra?\.\s)/i;
const RE_ESPECIALIDAD = /^M[ÉE]DIC[OA]\s*-\s*(.+)$/i;
const RE_NRO_RECETA = /^\d{10,}$/;

function parsearRcta(ctx: ContextoParser): ResultadoParserReceta {
  const { renglones } = ctx;
  const advertencias: AdvertenciaParser[] = [];

  const iRp = renglones.findIndex((r) => RE_RP.test(r.texto) && /^rp\b/i.test(r.texto));
  const encabezado = iRp >= 0 ? renglones.slice(0, iRp) : renglones;

  // Left half only: top row also has the paciente's CUIL barcode on the right, and some PDFs print two copies side by side.
  const bordeDerecho = Math.max(...renglones.flatMap((r) => r.items.map((i) => i.x + i.width)));
  const esNroReceta = (i: TextItemLite) => RE_NRO_RECETA.test(i.str.trim()) && i.x < bordeDerecho / 2;
  const textoIzquierdo = (r: Renglon) => colapsar(r.segmentos.filter((s) => s.x < bordeDerecho / 2).map((s) => s.texto).join(" "));
  const renglonNro = encabezado.find((r) => r.items.some(esNroReceta));
  const candidatos = (renglonNro?.items ?? []).filter(esNroReceta).sort((a, b) => a.x - b.x);
  const nroRecetaEmisor = candidatos[0]?.str.trim() ?? null;
  if (nroRecetaEmisor === null) {
    return { ok: false, error: { codigo: "SIN_NRO_RECETA", mensaje: MENSAJES_ERROR_PARSER.SIN_NRO_RECETA } };
  }

  const urlVerificacion = ctx.links.find((l) => esLinkDe(l.uri, RCTA_HOST, RCTA_PATH))?.uri ?? null;

  const creada = primerMatch(segmentosDe(encabezado), /Creada:\s*(\d{1,2}\/\d{1,2}\/\d{4})/i);
  const validaDesde = primerMatch(segmentosDe(encabezado), /V[áa]lida\s+desde:\s*(\d{1,2}\/\d{1,2}\/\d{4})/i);
  const fechaPrescripcion = creada ? parsearFechaDdMmAaaa(creada[1]!) : null;
  const fechaValidaDesde = validaDesde ? parsearFechaDdMmAaaa(validaDesde[1]!) : null;

  const pacienteNombre = primerMatch(segmentosDe(encabezado), /^Paciente:\s*(.+)$/i);
  const dni = primerMatch(segmentosDe(encabezado), /\bDNI:\s*([\d.]+)/i);
  const cuil = primerMatch(segmentosDe(encabezado), /\bCUIL:\s*([\d-]+)/i);
  const sexo = primerMatch(segmentosDe(encabezado), /^Sexo:\s*(.+)$/i);
  const nacimiento = primerMatch(segmentosDe(encabezado), /F\.?\s*Nac(?:imiento|\.)?:\s*(\d{1,2}\/\d{1,2}\/\d{4})/i);
  const credencial = primerMatch(segmentosDe(encabezado), /\bN\S{0,2}\s*Credencial:\s*(\S+)/i);
  const paciente: BorradorPaciente = {
    nombre: pacienteNombre ? separarNombre(pacienteNombre[1]!) : null,
    dni: dni ? dni[1]!.replace(/\D/g, "") : null,
    cuil: cuil ? cuil[1]!.replace(/\D/g, "") : null,
    sexo: sexo ? colapsar(sexo[1]!) : null,
    fechaNacimiento: nacimiento ? parsearFechaDdMmAaaa(nacimiento[1]!) : null,
    nroCredencial: credencial ? credencial[1]! : null,
  };

  let medicoNombre: NombreSeparado | null = null;
  let especialidad: string | null = null;
  const iEspecialidad = encabezado.findIndex((r) => r.segmentos.some((s) => RE_ESPECIALIDAD.test(s.texto)));
  if (iEspecialidad >= 0) {
    const segEsp = encabezado[iEspecialidad]!.segmentos.find((s) => RE_ESPECIALIDAD.test(s.texto))!;
    especialidad = colapsar(RE_ESPECIALIDAD.exec(segEsp.texto)![1]!);
    const centroEsp = (segEsp.x + segEsp.xFin) / 2;
    for (let i = iEspecialidad - 1; i >= 0; i--) {
      const candidatosNombre = encabezado[i]!.segmentos.filter((s) => !/^[\d\s]+$/.test(s.texto));
      if (candidatosNombre.length === 0) continue;
      candidatosNombre.sort((a, b) => Math.abs((a.x + a.xFin) / 2 - centroEsp) - Math.abs((b.x + b.xFin) / 2 - centroEsp));
      medicoNombre = separarNombre(candidatosNombre[0]!.texto.replace(/^Dra?\.\s*/i, ""));
      break;
    }
  }

  let matricula: string | null = null;
  let matriculaJurisdiccion: JurisdiccionMatriculaPdf | null = null;
  const matEncabezado = primerMatch(segmentosDe(encabezado), /Matr[íi]cula\s*(Prov|Nac)\.?\s*:?\s*([A-Z0-9][A-Z0-9./-]*)/i);
  const matPie = primerMatch(segmentosDe(iRp >= 0 ? renglones.slice(iRp) : renglones), /^(MP|MN)\.?\s*:?\s*(\d[\d./-]*)$/i);
  const matriculaPie = matPie ? matPie[2]!.replace(/[./-]+$/, "") : null;
  if (matEncabezado) {
    matriculaJurisdiccion = /^nac/i.test(matEncabezado[1]!) ? "NACIONAL" : "PROVINCIAL";
    matricula = matEncabezado[2]!.replace(/[./-]+$/, "");
    if (matriculaPie !== null && matriculaPie.toUpperCase() !== matricula.toUpperCase()) {
      advertencias.push({
        codigo: "MATRICULA_DISTINTA",
        mensaje: `La matrícula del encabezado (${matricula}) no coincide con la del pie de la receta (${matriculaPie}). Se usa la del encabezado: verificala.`,
      });
    }
  } else if (matPie) {
    matriculaJurisdiccion = matPie[1]!.toUpperCase() === "MN" ? "NACIONAL" : "PROVINCIAL";
    matricula = matriculaPie;
  }

  let diagnosticoCodigo: string | null = null;
  let diagnosticoDescripcion: string | null = null;
  let domicilioPaciente: string | null = null;
  let items: BorradorItem[] = [];
  let finCuerpo = renglones.length;
  if (iRp >= 0) {
    const lineas: string[] = [];
    const restoRp = RE_RP.exec(textoIzquierdo(renglones[iRp]!))?.[1]?.trim() ?? "";
    if (restoRp.length > 0) lineas.push(restoRp);
    for (let i = iRp + 1; i < renglones.length; i++) {
      const texto = textoIzquierdo(renglones[i]!);
      if (texto.length === 0) continue;
      const diag = RE_DIAGNOSTICO.exec(texto);
      if (diag) {
        finCuerpo = i + 1;
        const valor = colapsar(diag[1]!);
        const conCodigo = RE_DIAGNOSTICO_CODIGO.exec(valor);
        if (conCodigo) {
          diagnosticoCodigo = conCodigo[1]!;
          diagnosticoDescripcion = colapsar(conCodigo[2]!);
        } else if (valor.length > 0) {
          diagnosticoDescripcion = valor;
        }
        break;
      }
      if (RE_FIN_CUERPO.test(renglones[i]!.segmentos[0]!.texto)) {
        finCuerpo = i;
        break;
      }
      lineas.push(texto);
    }
    const bloques = separarBloquesCuerpo(lineas);
    // First "- " line without a dose unit right after Rp./ is patient domicilio (PDF only).
    const primera = bloques[0]![0] ?? "";
    if (RE_GUION_INICIAL.test(primera) && !RE_TOKEN_UNIDAD_DOSIS.test(primera)) {
      domicilioPaciente = domicilioDesdeRenglon(primera);
      bloques[0]!.shift();
      if (bloques[0]!.length === 0 && bloques.length > 1) bloques.shift();
    }
    items = bloques.map((bloque, i) => {
      const cuerpo = parsearCuerpo(bloque);
      advertencias.push(...cuerpo.advertencias.map((a) => ({ ...a, mensaje: conItem(a.mensaje, i + 1, bloques.length) })));
      return cuerpo.item;
    });
  }

  let contacto: ContactoMedico | null = null;
  for (const texto of textosDe(renglones.slice(finCuerpo))) {
    contacto = leerContactoMedico(texto);
    if (contacto) break;
  }

  const medico: BorradorMedico = {
    nombre: medicoNombre,
    especialidad,
    matricula,
    matriculaJurisdiccion,
    direccionRegistrada: contacto?.direccion ?? null,
    telefono: contacto?.telefono ?? null,
    email: contacto?.email ?? null,
  };

  if (items.length === 0) {
    items = [{ formaFarmaceutica: null, cantidadUnidades: null, fraccionDosisPorUnidad: "1", posologia: null, duracionTratamientoDias: null, componentes: [] }];
  }

  const faltante = (mensaje: string) => advertencias.push({ codigo: "DATO_FALTANTE", mensaje });
  if (!paciente.nombre) faltante("No se encontró el nombre del paciente.");
  if (!medicoNombre) faltante("No se encontró el nombre del médico.");
  if (!matricula) faltante("No se encontró la matrícula del médico.");
  if (!fechaPrescripcion) faltante("No se encontró la fecha de creación de la receta.");
  if (iRp < 0) faltante("No se encontró el cuerpo de la receta (Rp./).");
  else {
    items.forEach((item, i) => {
      if (item.componentes.length === 0) faltante(conItem("No se encontraron componentes con su dosis.", i + 1, items.length));
      if (item.cantidadUnidades === null) faltante(conItem("No se encontró la cantidad de unidades (por ejemplo, «30 comprimidos»).", i + 1, items.length));
    });
  }

  return {
    ok: true,
    borrador: {
      emisor: "RCTA",
      nroRecetaEmisor,
      urlVerificacion,
      fechaPrescripcion,
      fechaValidaDesde,
      diagnosticoCodigo,
      diagnosticoDescripcion,
      domicilioPaciente,
      paciente,
      medico,
      items,
    },
    advertencias,
  };
}

export const ESTRATEGIA_RCTA: EstrategiaEmisor = {
  codigo: "RCTA",
  detectar: (ctx) =>
    ctx.links.some((l) => esLinkDe(l.uri, RCTA_HOST, RCTA_PATH)) ||
    ctx.renglones.some((r) => {
      const registro = RE_REGISTRO_EMISOR.exec(r.texto);
      return registro !== null && RCTA_REGISTROS.includes(registro[0]);
    }),
  parsear: parsearRcta,
};

/** Tried in order; add a new emisor as its own strategy rather than branching inside another. */
export const ESTRATEGIAS_EMISOR: readonly EstrategiaEmisor[] = [ESTRATEGIA_RCTA];

export function parsearRecetaPdf(input: RecetaPdfInput, estrategias: readonly EstrategiaEmisor[] = ESTRATEGIAS_EMISOR): ResultadoParserReceta {
  const renglones = input.pages.flatMap((items, pagina) => agruparRenglones(items, pagina));
  if (renglones.length === 0) {
    return { ok: false, error: { codigo: "SIN_TEXTO", mensaje: MENSAJES_ERROR_PARSER.SIN_TEXTO } };
  }
  const ctx: ContextoParser = { renglones, links: input.links };
  const estrategia = estrategias.find((e) => e.detectar(ctx));
  if (!estrategia) {
    return { ok: false, error: { codigo: "FORMATO_NO_RECONOCIDO", mensaje: MENSAJES_ERROR_PARSER.FORMATO_NO_RECONOCIDO } };
  }
  return estrategia.parsear(ctx);
}
