/**
 * Etiqueta content rules (openspec/specs/etiqueta-preparado/spec.md).
 * `infrastructure/etiqueta-pdf.ts` lays out `ContenidoEtiqueta`; `formatearContenidoEtiqueta` serializes it for `etiqueta.contenido`.
 */
import { dec } from "@/shared/decimal";
import { formatNumero } from "@/shared/format/cantidad";
import { FORMA_FARMACEUTICA_LABELS } from "@/shared/labels/enum-labels";
import { ordenarComponentes } from "@/modules/elaboracion/domain/orden-componentes";
import { dosisPorTomaDePosologia, tomasPorDiaDePosologia } from "@/modules/recetas/domain/receta-pdf-parser";
import type { ModoExpresion } from "@/modules/recetas/domain/receta";
import { esTipoVencimientoEnDias, type TipoVencimientoPreparado } from "./vencimiento";

type FormaFarmaceutica = keyof typeof FORMA_FARMACEUTICA_LABELS;

export interface ComponenteEtiqueta {
  drogaNombre: string;
  cantidad: string | null;
  unidadSimbolo: string;
  modoExpresion: ModoExpresion;
  esPrincipioActivo: boolean;
  /** When true, its Rp/ line reads "Droga (ps)". */
  esPsicotropico?: boolean;
  /** 0-based load order (`null` = legacy record without order). */
  posicion?: number | null;
}

export interface DatosEtiqueta {
  formaFarmaceutica: string;
  cantidadUnidades: number;
  cantidadTotal?: string | null;
  unidadTotalSimbolo?: string | null;
  componentes: readonly ComponenteEtiqueta[];
  asientoNumeroCorrelativo: string | null;
  recetaNumeroInterno: string;
  pacienteTexto: string;
  medicoNombre: string;
  medicoApellido: string;
  medicoMatricula: string;
  medicoJurisdiccion: "PROVINCIAL" | "NACIONAL";
  /** The DT TITULAR (never a suplente) vigente on the confirmation date, else the current one; `null` if none. */
  directorTecnico: { nombre: string; apellido: string; matricula: string } | null;
  tenantDomicilio: string | null;
  tenantTelefonoFijo: string | null;
  tenantTelefonoCelular: string | null;
  posologia: string | null;
  fraccionDosisPorUnidad: string;
  /** `YYYY-MM-DD` snapshot at confirmation; `null` keeps the blank "Vence" line. */
  fechaVencimiento: string | null;
  tipoVencimiento: TipoVencimientoPreparado | null;
  excipientes?: readonly string[];
}

export interface OpcionesEtiqueta {
  incluirExcipientes?: boolean;
}

export interface ContenidoEtiqueta {
  directorTecnico: { nombre: string; matricula: string } | null;
  domicilio: string | null;
  telefonoFijo: string | null;
  celular: string | null;
  rp: string[];
  vence: string;
  recetaNumero: string;
  dosis: string | null;
  cantidad: number;
  cantidadTotal?: string;
  forma: string;
  via: string | null;
  fraccionDosis: string | null;
  conservacion: string;
  medico: string;
  paciente: string | null;
}

/** Uses the libro recetario asiento number; falls back to `recetaNumeroInterno` defensively. */
export function numeroRecetaEtiqueta(datos: Pick<DatosEtiqueta, "asientoNumeroCorrelativo" | "recetaNumeroInterno">): string {
  return datos.asientoNumeroCorrelativo ?? datos.recetaNumeroInterno;
}

/** Blank "Vence" line for legacy preparaciones without `fecha_vencimiento` (filled by hand). */
export const VENCE_ETIQUETA = "Vence: ______";

/** Formats "Vence: MM/YY", or "Vence: DD/MM/YY" for day-counted tipos (openspec/specs/vencimiento-preparado/spec.md R12). */
export function formatearVenceEtiqueta(fechaVencimiento: string | null, tipo: TipoVencimientoPreparado | null = null): string {
  if (fechaVencimiento === null) return VENCE_ETIQUETA;
  const [anio, mes, dia] = fechaVencimiento.split("-");
  return esTipoVencimientoEnDias(tipo) ? `Vence: ${dia}/${mes}/${anio!.slice(-2)}` : `Vence: ${mes}/${anio!.slice(-2)}`;
}

/** SUSPENSION is ambiguous (oral or topical), so it has no default vía. */
const VIA_POR_FORMA: Readonly<Record<FormaFarmaceutica, readonly [singular: string, plural: string] | null>> = {
  CAPSULA: ["Oral", "Orales"],
  COMPRIMIDO: ["Oral", "Orales"],
  JARABE: ["Oral", "Orales"],
  POLVO: ["Oral", "Orales"],
  CREMA: ["Uso externo", "Uso externo"],
  GEL: ["Uso externo", "Uso externo"],
  UNGUENTO: ["Uso externo", "Uso externo"],
  LOCION: ["Uso externo", "Uso externo"],
  OVULO: ["Vaginal", "Vaginales"],
  SUPOSITORIO: ["Rectal", "Rectales"],
  SOLUCION_USO_INTERNO: ["Uso interno", "Uso interno"],
  SOLUCION_USO_EXTERNO: ["Uso externo", "Uso externo"],
  SUSPENSION: null,
};

export function viaDeAdministracion(forma: string, cantidad: number): string | null {
  const via = VIA_POR_FORMA[forma as FormaFarmaceutica];
  if (!via) return null;
  return cantidad === 1 ? via[0] : via[1];
}

/** Lists every principio activo; falls back to all non-CS/CSP components when none is flagged so the label is never empty. */
export function componentesRp(componentes: readonly ComponenteEtiqueta[]): ComponenteEtiqueta[] {
  const ordenados = ordenarComponentes(componentes);
  const activos = ordenados.filter((c) => c.esPrincipioActivo);
  return activos.length > 0 ? activos : ordenados.filter((c) => c.modoExpresion !== "CS" && c.modoExpresion !== "CSP");
}

export const MARCA_EXCIPIENTE = "(excipiente)";

/** Appends non-Rp/ components and excipientes marked "(excipiente)", deduplicated (a c.s.p. component and the excipiente used often match). */
export function lineasExcipientesRp(datos: Pick<DatosEtiqueta, "componentes" | "excipientes">): string[] {
  const enRp = new Set(componentesRp(datos.componentes));
  const lineas = [
    ...ordenarComponentes(datos.componentes)
      .filter((c) => !enRp.has(c))
      .map(formatearLineaRp),
    ...(datos.excipientes ?? []).map(textoDeUnaLinea).filter((t): t is string => t !== null),
  ];
  return [...new Set(lineas)].map((linea) => `${linea} ${MARCA_EXCIPIENTE}`);
}

export const LINEAS_RP_POR_COLUMNA = 7;

export const MAX_LINEAS_RP = LINEAS_RP_POR_COLUMNA * 2;

/** Lays out up to 7 lines in 1 column, 8–14 in 2 balanced columns, and caps printed labels at 14 (keeping all lines in `etiqueta.contenido`). */
export function columnasRp(rp: readonly string[]): string[][] {
  if (rp.length === 0) return [];
  const lineas = rp.length > MAX_LINEAS_RP ? [...rp.slice(0, MAX_LINEAS_RP - 1), `… y ${rp.length - (MAX_LINEAS_RP - 1)} más`] : [...rp];
  if (lineas.length <= LINEAS_RP_POR_COLUMNA) return [lineas];
  const corte = Math.ceil(lineas.length / 2);
  return [lineas.slice(0, corte), lineas.slice(corte)];
}

export const MOSTRAR_PACIENTE_EN_ETIQUETA = true;

export const FORMAS_POR_UNIDAD: ReadonlySet<string> = new Set(["CAPSULA", "COMPRIMIDO", "OVULO", "SUPOSITORIO"]);

/** Forms not counted in units print `cantidadTotal` (openspec/specs/etiqueta-preparado/spec.md R11) instead of a unit count. */
export function cantidadTotalEtiqueta(forma: string, cantidadTotal: string | null | undefined, unidadTotalSimbolo: string | null | undefined): string | null {
  if (FORMAS_POR_UNIDAD.has(forma) || !cantidadTotal || !dec(cantidadTotal).greaterThan(0)) return null;
  const unidad = textoDeUnaLinea(unidadTotalSimbolo);
  return unidad ? `${formatNumero(cantidadTotal)} ${unidad}` : formatNumero(cantidadTotal);
}

/** ASCII on purpose: the PDF's standard fonts (WinAnsi) have no "⅓". */
const FRACCIONES_ETIQUETA: ReadonlyArray<{ valor: number; texto: string }> = [
  { valor: 0.5, texto: "1/2" },
  { valor: 1 / 3, texto: "1/3" },
  { valor: 0.25, texto: "1/4" },
];

export function fraccionDosisEtiqueta(forma: string, fraccionDosisPorUnidad: string): string | null {
  const valor = dec(fraccionDosisPorUnidad);
  if (!FORMAS_POR_UNIDAD.has(forma) || !valor.greaterThan(0) || valor.greaterThanOrEqualTo(1)) return null;
  const texto = FRACCIONES_ETIQUETA.find((f) => valor.minus(f.valor).abs().lessThan(0.001))?.texto ?? formatNumero(fraccionDosisPorUnidad);
  return `${texto} Dosis`;
}

const UNIDAD_DOSIS: Readonly<Record<string, string>> = {
  CAPSULA: "cáp",
  COMPRIMIDO: "comp",
  OVULO: "óvulos",
  SUPOSITORIO: "sup",
};

/**
 * Units per day (`tomasPorDia * dosisPorToma / fraccionDosisPorUnidad`, openspec/specs/importacion-receta-pdf/spec.md);
 * falls back to raw posología when not unit-counted or unreadable.
 */
export function dosisEtiqueta(forma: string, posologia: string | null, fraccionDosisPorUnidad: string): string | null {
  const texto = textoDeUnaLinea(posologia);
  if (texto === null) return null;
  const unidad = UNIDAD_DOSIS[forma];
  const tomas = tomasPorDiaDePosologia(texto);
  if (!unidad || tomas === null || !dec(fraccionDosisPorUnidad).greaterThan(0)) return texto;
  const porDia = tomas.times(dosisPorTomaDePosologia(texto)).div(fraccionDosisPorUnidad);
  return `${formatNumero(porDia, 2)} ${unidad}/día`;
}

export function textoDeUnaLinea(valor: string | null | undefined): string | null {
  const limpio = (valor ?? "").trim().replace(/\s+/g, " ");
  return limpio === "" ? null : limpio;
}

export const CONSERVACION_ETIQUETA = "Conservar en lugar fresco y seco";

/** R13: an aqueous preparado without conservante goes to the fridge. */
export const CONSERVACION_HELADERA_ETIQUETA = "Conservar en heladera (2 °C a 8 °C)";

export function conservacionEtiqueta(tipo: TipoVencimientoPreparado | null): string {
  return tipo === "ACUOSA_SIN_CONSERVANTE" ? CONSERVACION_HELADERA_ETIQUETA : CONSERVACION_ETIQUETA;
}

export function formatearLineaRp(componente: Pick<ComponenteEtiqueta, "drogaNombre" | "cantidad" | "unidadSimbolo" | "esPsicotropico">): string {
  const droga = componente.esPsicotropico ? `${componente.drogaNombre} (ps)` : componente.drogaNombre;
  if (componente.cantidad === null) return droga;
  return `${droga} ${formatNumero(componente.cantidad)} ${componente.unidadSimbolo}`;
}

const PLURAL_FORMA: Readonly<Record<FormaFarmaceutica, string>> = {
  CAPSULA: "Cápsulas",
  COMPRIMIDO: "Comprimidos",
  CREMA: "Cremas",
  GEL: "Geles",
  UNGUENTO: "Ungüentos",
  JARABE: "Jarabes",
  SOLUCION_USO_INTERNO: "Soluciones",
  SOLUCION_USO_EXTERNO: "Soluciones",
  SUSPENSION: "Suspensiones",
  POLVO: "Polvos",
  OVULO: "Óvulos",
  SUPOSITORIO: "Supositorios",
  LOCION: "Lociones",
};

/** Overrides app labels where the vía line already states the use. */
const SINGULAR_FORMA_ETIQUETA: Readonly<Partial<Record<FormaFarmaceutica, string>>> = {
  SOLUCION_USO_INTERNO: "Solución",
  SOLUCION_USO_EXTERNO: "Solución",
};

export function formaSegunCantidad(forma: string, cantidad: number): string {
  if (cantidad === 1) return SINGULAR_FORMA_ETIQUETA[forma as FormaFarmaceutica] ?? FORMA_FARMACEUTICA_LABELS[forma as FormaFarmaceutica] ?? forma;
  return PLURAL_FORMA[forma as FormaFarmaceutica] ?? forma;
}

/** Intentionally omits MP/MN prefix to match the farmacia's label. */
export function formatearMedicoEtiqueta(datos: Pick<DatosEtiqueta, "medicoNombre" | "medicoApellido" | "medicoMatricula">): string {
  return `Médico: ${datos.medicoNombre} ${datos.medicoApellido}  -  MAT:${datos.medicoMatricula}`;
}

export function armarContenidoEtiqueta(datos: DatosEtiqueta, opciones: OpcionesEtiqueta = {}): ContenidoEtiqueta {
  const dt = datos.directorTecnico;
  const cantidadTotal = cantidadTotalEtiqueta(datos.formaFarmaceutica, datos.cantidadTotal, datos.unidadTotalSimbolo);
  // With a cantidad total the forma and vía read in singular ("100 g" + "Crema" / "Uso externo").
  const cantidad = cantidadTotal ? 1 : datos.cantidadUnidades;
  return {
    directorTecnico: dt ? { nombre: `${dt.nombre} ${dt.apellido}`.toLocaleUpperCase("es-AR"), matricula: dt.matricula } : null,
    domicilio: textoDeUnaLinea(datos.tenantDomicilio),
    telefonoFijo: textoDeUnaLinea(datos.tenantTelefonoFijo),
    celular: textoDeUnaLinea(datos.tenantTelefonoCelular),
    rp: [...componentesRp(datos.componentes).map(formatearLineaRp), ...(opciones.incluirExcipientes ? lineasExcipientesRp(datos) : [])],
    vence: formatearVenceEtiqueta(datos.fechaVencimiento, datos.tipoVencimiento),
    recetaNumero: numeroRecetaEtiqueta(datos),
    dosis: dosisEtiqueta(datos.formaFarmaceutica, datos.posologia, datos.fraccionDosisPorUnidad),
    cantidad,
    ...(cantidadTotal ? { cantidadTotal } : {}),
    forma: formaSegunCantidad(datos.formaFarmaceutica, cantidad),
    via: viaDeAdministracion(datos.formaFarmaceutica, cantidad),
    fraccionDosis: fraccionDosisEtiqueta(datos.formaFarmaceutica, datos.fraccionDosisPorUnidad),
    conservacion: conservacionEtiqueta(datos.tipoVencimiento),
    medico: formatearMedicoEtiqueta(datos),
    paciente: MOSTRAR_PACIENTE_EN_ETIQUETA ? textoDeUnaLinea(datos.pacienteTexto) : null,
  };
}

/** Reason a CONFIRMADA preparación's etiqueta cannot be printed (openspec/specs/reserva-stock-preparacion/spec.md R22), or `null` if printable. */
export function motivoEtiquetaNoImprimible(datos: { recetaEstado: string; asientoSinEfecto: boolean; asientoNumeroCorrelativo: string | null }): string | null {
  if (datos.recetaEstado === "ANULADA") return "La receta está anulada: no se pueden imprimir sus etiquetas.";
  if (datos.asientoSinEfecto) {
    const asiento = datos.asientoNumeroCorrelativo ? ` (asiento Nº ${datos.asientoNumeroCorrelativo})` : "";
    return `El asiento de esta preparación en el libro recetario${asiento} quedó sin efecto (anulado o rectificado): su etiqueta ya no se puede imprimir.`;
  }
  return null;
}

export function hrefEtiquetaPdf(preparacionId: string, tamanoId: string, celda: { columna: number; fila: number }): string {
  return `/api/preparaciones/${encodeURIComponent(preparacionId)}/etiqueta/pdf?tamano=${encodeURIComponent(tamanoId)}&columna=${celda.columna}&fila=${celda.fila}`;
}

/** `<preparacionId>.<tamanoId>.<columna>.<fila>` (ids are uuids, never contain "."). */
export interface EtiquetaEnPdf {
  preparacionId: string;
  tamanoId: string;
  celda: { columna: number; fila: number };
}

/** Single-PDF batch print URL (openspec/specs/hoja-etiquetas/spec.md R14), preserving order. */
export function hrefEtiquetasPdf(etiquetas: readonly EtiquetaEnPdf[]): string {
  const query = etiquetas.map((e) => `e=${encodeURIComponent(`${e.preparacionId}.${e.tamanoId}.${e.celda.columna}.${e.celda.fila}`)}`).join("&");
  return `/api/preparaciones/etiquetas/pdf?${query}`;
}

export function leerEtiquetaEnPdf(valor: string): { preparacionId: string; tamanoId: string; columna: string; fila: string } | null {
  const partes = valor.split(".");
  if (partes.length !== 4 || partes.some((parte) => parte === "")) return null;
  const [preparacionId, tamanoId, columna, fila] = partes;
  return { preparacionId, tamanoId, columna, fila };
}

export function formatearContenidoEtiqueta(contenido: ContenidoEtiqueta): string {
  const dt = contenido.directorTecnico;
  const lineas = [
    dt ? `Director Técnico ${dt.nombre} - MAT. ${dt.matricula}` : "Director Técnico ______",
    contenido.domicilio,
    contenido.telefonoFijo ? `${PREFIJO_TELEFONO_FIJO}${contenido.telefonoFijo}` : null,
    contenido.celular ? `${PREFIJO_CELULAR}${contenido.celular}` : null,
    "Rp/",
    ...contenido.rp,
    contenido.vence,
    `Receta N ${contenido.recetaNumero}`,
    contenido.dosis ? `${PREFIJO_DOSIS}${contenido.dosis}` : null,
    contenido.cantidadTotal
      ? `${PREFIJO_CANTIDAD_TOTAL}${contenido.cantidadTotal}${SEPARADOR_VIA}${contenido.forma}${contenido.via ? `${SEPARADOR_VIA}${contenido.via}` : ""}`
      : `${contenido.cantidad} ${contenido.forma}${contenido.via ? ` — ${contenido.via}` : ""}`,
    contenido.fraccionDosis ? `${PREFIJO_FRACCION}${contenido.fraccionDosis}` : null,
    contenido.conservacion,
    contenido.paciente ? `Paciente ${contenido.paciente}` : null,
    contenido.medico,
  ];
  return lineas.filter((l): l is string => l !== null).join("\n");
}

const PREFIJO_DT = "Director Técnico ";
const DT_VACIO = "Director Técnico ______";
const SEPARADOR_MATRICULA = " - MAT. ";
const PREFIJO_RECETA = "Receta N ";
const PREFIJO_VENCE = "Vence: ";
const PREFIJO_PACIENTE = "Paciente ";
const SEPARADOR_VIA = " — ";
const PREFIJO_TELEFONO_FIJO = "Teléfono fijo ";
const PREFIJO_CELULAR = "Celular ";
const PREFIJO_DOSIS = "Dosis: ";
const PREFIJO_FRACCION = "Por unidad: ";
/** Distinguishes R11 quantity lines ("Cantidad: ...") from unit-count lines that start with digits. */
const PREFIJO_CANTIDAD_TOTAL = "Cantidad: ";

/**
 * Parses `etiqueta.contenido` back into `ContenidoEtiqueta` so reprints match the original snapshot
 * (openspec/specs/vencimiento-preparado/spec.md R7); returns `null` for legacy layouts.
 */
export function parsearContenidoEtiqueta(texto: unknown): ContenidoEtiqueta | null {
  if (typeof texto !== "string" || texto.length === 0) return null;
  const lineas = texto.split("\n");
  let i = 0;

  const lineaDt = lineas[i++];
  let directorTecnico: ContenidoEtiqueta["directorTecnico"];
  if (lineaDt === DT_VACIO) {
    directorTecnico = null;
  } else if (lineaDt?.startsWith(PREFIJO_DT) && lineaDt.includes(SEPARADOR_MATRICULA)) {
    const resto = lineaDt.slice(PREFIJO_DT.length);
    const corte = resto.lastIndexOf(SEPARADOR_MATRICULA);
    directorTecnico = { nombre: resto.slice(0, corte), matricula: resto.slice(corte + SEPARADOR_MATRICULA.length) };
  } else {
    return null;
  }

  // Domicilio and phone lines are omitted when null (also absent in legacy snapshots).
  const esTelefono = (l: string | undefined) => !!l && (l.startsWith(PREFIJO_TELEFONO_FIJO) || l.startsWith(PREFIJO_CELULAR));
  let domicilio: string | null = null;
  if (lineas[i] !== "Rp/" && !esTelefono(lineas[i])) domicilio = lineas[i++] ?? null;
  let telefonoFijo: string | null = null;
  if (lineas[i]?.startsWith(PREFIJO_TELEFONO_FIJO)) telefonoFijo = lineas[i++]!.slice(PREFIJO_TELEFONO_FIJO.length);
  let celular: string | null = null;
  if (lineas[i]?.startsWith(PREFIJO_CELULAR)) celular = lineas[i++]!.slice(PREFIJO_CELULAR.length);
  if (lineas[i++] !== "Rp/") return null;

  const indiceReceta = lineas.findIndex((l, j) => j > i && l.startsWith(PREFIJO_RECETA) && lineas[j - 1]?.startsWith(PREFIJO_VENCE));
  if (indiceReceta < 0) return null;
  const rp = lineas.slice(i, indiceReceta - 1);
  const vence = lineas[indiceReceta - 1]!;
  const recetaNumero = lineas[indiceReceta]!.slice(PREFIJO_RECETA.length);
  i = indiceReceta + 1;
  let dosis: string | null = null;
  if (lineas[i]?.startsWith(PREFIJO_DOSIS)) dosis = lineas[i++]!.slice(PREFIJO_DOSIS.length);

  const lineaCantidad = lineas[i++];
  let cantidad: number;
  let cantidadTotal: string | null = null;
  let formaTexto: string;
  let via: string | null;
  if (lineaCantidad?.startsWith(PREFIJO_CANTIDAD_TOTAL)) {
    const partes = lineaCantidad.slice(PREFIJO_CANTIDAD_TOTAL.length).split(SEPARADOR_VIA);
    if (partes.length < 2 || partes.length > 3 || !partes[0] || !partes[1]) return null;
    cantidad = 1;
    cantidadTotal = partes[0];
    formaTexto = partes[1];
    via = partes[2] ?? null;
  } else {
    const cantidadMatch = lineaCantidad ? /^(\d+) (.+)$/.exec(lineaCantidad) : null;
    if (!cantidadMatch) return null;
    cantidad = Number(cantidadMatch[1]);
    const resto = cantidadMatch[2]!;
    const corte = resto.indexOf(SEPARADOR_VIA);
    formaTexto = corte < 0 ? resto : resto.slice(0, corte);
    via = corte < 0 ? null : resto.slice(corte + SEPARADOR_VIA.length);
  }

  let fraccionDosis: string | null = null;
  if (lineas[i]?.startsWith(PREFIJO_FRACCION)) fraccionDosis = lineas[i++]!.slice(PREFIJO_FRACCION.length);
  const conservacion = lineas[i++];
  if (conservacion === undefined) return null;
  let paciente: string | null = null;
  if (lineas[i]?.startsWith(PREFIJO_PACIENTE) && i < lineas.length - 1) paciente = lineas[i++]!.slice(PREFIJO_PACIENTE.length);
  const medico = lineas[i++];
  if (medico === undefined || i !== lineas.length) return null;

  return {
    directorTecnico,
    domicilio,
    telefonoFijo,
    celular,
    rp,
    vence,
    recetaNumero,
    dosis,
    cantidad,
    ...(cantidadTotal ? { cantidadTotal } : {}),
    forma: formaTexto,
    via,
    fraccionDosis,
    conservacion,
    medico,
    paciente,
  };
}
