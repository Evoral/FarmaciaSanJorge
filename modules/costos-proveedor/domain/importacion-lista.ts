/**
 * Preview evaluation for supplier price list imports (openspec/specs/costos-proveedor/spec.md R13, R17-R19).
 * Shared by server and browser so both apply the same rules; state precedence:
 * OMITIDA_PRESENTACION > OMITIDA > SIN_ASOCIAR > OMITIDA_UNIDAD > DUPLICADA > PRECIO_INVALIDO > MAS_ANTIGUA > SIN_CAMBIOS > ASOCIADA.
 */
import { Decimal, dec } from "@/shared/decimal";
import { formatFechaIso } from "@/shared/format/fecha";
import { esFechaIso } from "@/shared/validation";
import { resolverDroga } from "@/modules/recetas/domain/importacion-receta";
import type { AliasDroga, ViaMatchDroga } from "@/modules/recetas/domain/importacion-receta";
import { detectarDuplicados, planVersionar, unidadPrecioPorDefecto, validarFilaCosto } from "./costo-proveedor";
import type { TipoMagnitudCosto, UnidadParaCosto } from "./costo-proveedor";
import type { FormatoLista } from "./archivo-lista";
import type { FilaListaLeida } from "./parsers/lista-xlsx-crystal";
import { interpretarNumero, numeroParaInput } from "@/shared/decimal/numero-ingresado";

export const ESTADOS_FILA_LISTA = [
  "ASOCIADA",
  "SIN_ASOCIAR",
  "DUPLICADA",
  "PRECIO_INVALIDO",
  "MAS_ANTIGUA",
  "SIN_CAMBIOS",
  "OMITIDA_PRESENTACION",
  "OMITIDA_UNIDAD",
  "OMITIDA",
] as const;
export type EstadoFilaLista = (typeof ESTADOS_FILA_LISTA)[number];

export const ESTADO_FILA_LISTA_LABELS: Readonly<Record<EstadoFilaLista, string>> = {
  ASOCIADA: "Asociada",
  SIN_ASOCIAR: "Sin asociar",
  DUPLICADA: "Duplicada",
  PRECIO_INVALIDO: "Precio inválido",
  MAS_ANTIGUA: "Más antigua",
  SIN_CAMBIOS: "Sin cambios",
  OMITIDA_PRESENTACION: "Omitida (presentación)",
  OMITIDA_UNIDAD: "Omitida (unidad)",
  OMITIDA: "Omitida",
};

export const VARIACION_ALTA_PORCENTAJE = 50;

export const ESTADOS_QUE_BLOQUEAN: readonly EstadoFilaLista[] = ["DUPLICADA", "PRECIO_INVALIDO"];

export interface DrogaParaLista {
  id: string;
  nombre: string;
  tipoMagnitud: string;
  unidadBaseId: string;
}

export interface UnidadParaLista {
  id: string;
  codigo: string;
  simbolo: string;
  tipoMagnitud: string;
  factorABase: string;
  vigente: boolean;
}

export interface VigenteParaLista {
  id: string;
  drogaId: string;
  precioInformado: string;
  unidadPrecioId: string;
  unidadPrecioSimbolo: string;
  costoUnitario: string;
  fechaPrecio: string;
  alicuotaIva: string;
}

export interface ContextoEvaluacionLista {
  fechaLista: string;
  drogas: ReadonlyMap<string, DrogaParaLista>;
  unidades: ReadonlyMap<string, UnidadParaLista>;
  vigentePorDroga: ReadonlyMap<string, VigenteParaLista>;
}

export interface EntradaFilaLista {
  drogaId: string | null;
  precio: string | null;
  unidadPrecioId: string | null;
  omitida: boolean;
  presentacion: string | null;
  unidadListaId: string | null;
  /** R7a: `null` inherits the vigente's or the tenant default. */
  alicuotaIva: string | null;
}

export interface EvaluacionFilaLista {
  estado: EstadoFilaLista;
  precioCanonico: string | null;
  costoUnitario: string | null;
  variacionPct: string | null;
  variacionAlta: boolean;
  mensaje: string | null;
}

export function mensajeFechaListaInvalida(fechaLista: string, jornadaActual: string): string | null {
  if (!esFechaIso(fechaLista)) return "La fecha de la lista debe ser una fecha válida.";
  if (fechaLista > jornadaActual) return "La fecha de la lista no puede ser posterior a hoy.";
  return null;
}

export function mensajeListaYaImportada(fecha: string): string {
  return `Esta lista ya fue importada para este proveedor el ${fecha}.`;
}

/** Opens with the last non-empty sheet (workbooks have one sheet per date, newest last). */
export function hojaPorDefecto(hojas: readonly HojaLibro[]): string | null {
  for (let i = hojas.length - 1; i >= 0; i--) if (!hojas[i]!.vacia) return hojas[i]!.nombre;
  return null;
}

/** Uses `interpretarNumero` (es-AR thousands, comma decimals; ambiguous "1.125" refused). */
export function parsearPrecioIngresado(texto: string | null | undefined): string | null {
  const numero = interpretarNumero(sinSimboloPeso(texto));
  return numero.ok && !numero.valor.startsWith("-") ? dec(numero.valor).toFixed() : null;
}

export function mensajePrecioIngresado(texto: string | null | undefined): string {
  const numero = interpretarNumero(sinSimboloPeso(texto));
  return numero.ok ? "El precio debe ser mayor a cero." : numero.mensaje;
}

function sinSimboloPeso(texto: string | null | undefined): string {
  return (texto ?? "").trim().replace(/^\$\s*/, "");
}

/** Non-null sentinel for `validarFilaCosto` (value ignored). */
const FECHA_BAJA_CUALQUIERA = new Date(0);

function aUnidadParaCosto(unidad: UnidadParaLista): UnidadParaCosto {
  return { id: unidad.id, codigo: unidad.codigo, factorABase: unidad.factorABase, tipoMagnitud: unidad.tipoMagnitud, fechaBaja: unidad.vigente ? null : FECHA_BAJA_CUALQUIERA };
}

function variacionDe(costoNuevo: string, costoVigente: string): { pct: string; alta: boolean } | null {
  const anterior = dec(costoVigente);
  if (!anterior.greaterThan(0)) return null;
  const variacion = dec(costoNuevo).minus(anterior).dividedBy(anterior).times(100);
  return { pct: variacion.toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toFixed(1), alta: variacion.abs().greaterThan(VARIACION_ALTA_PORCENTAJE) };
}

function evaluarPrecio(
  contexto: ContextoEvaluacionLista,
  entrada: EntradaFilaLista,
  droga: DrogaParaLista,
): { precio: string | null; costoUnitario: string | null; mensaje: string | null } {
  const precio = parsearPrecioIngresado(entrada.precio);
  if (precio === null) return { precio, costoUnitario: null, mensaje: mensajePrecioIngresado(entrada.precio) };
  if (!dec(precio).greaterThan(0)) return { precio, costoUnitario: null, mensaje: "El precio debe ser mayor a cero." };
  const unidadPrecio = entrada.unidadPrecioId ? contexto.unidades.get(entrada.unidadPrecioId) : undefined;
  if (!unidadPrecio) return { precio, costoUnitario: null, mensaje: "Elegí la unidad del precio." };
  const unidadBase = contexto.unidades.get(droga.unidadBaseId);
  if (!unidadBase) return { precio, costoUnitario: null, mensaje: "La droga no tiene una unidad base conocida." };
  const validacion = validarFilaCosto({ precioInformado: precio, unidadPrecio: aUnidadParaCosto(unidadPrecio), unidadBase });
  if (!validacion.ok) return { precio, costoUnitario: null, mensaje: validacion.mensaje };
  return { precio, costoUnitario: validacion.costoUnitario, mensaje: null };
}

const MAGNITUD_LABELS: Readonly<Record<string, string>> = { MASA: "masa", VOLUMEN: "volumen", UNIDADES: "unidades" };

function mensajeUnidadIncompatible(contexto: ContextoEvaluacionLista, entrada: EntradaFilaLista, droga: DrogaParaLista): string | null {
  if (entrada.unidadListaId === null || entrada.unidadPrecioId !== entrada.unidadListaId) return null;
  const unidadLista = contexto.unidades.get(entrada.unidadListaId);
  const unidadBase = contexto.unidades.get(droga.unidadBaseId);
  if (!unidadLista || !unidadBase || unidadLista.tipoMagnitud === unidadBase.tipoMagnitud) return null;
  const magnitud = MAGNITUD_LABELS[unidadBase.tipoMagnitud] ?? unidadBase.tipoMagnitud.toLowerCase();
  return `La lista da el precio por ${unidadLista.simbolo} y ${droga.nombre} se mide en ${unidadBase.simbolo} (${magnitud}): sin densidad no se puede convertir.`;
}

export function evaluarFilasLista(contexto: ContextoEvaluacionLista, entradas: readonly EntradaFilaLista[]): EvaluacionFilaLista[] {
  const drogaDe = (entrada: EntradaFilaLista) => (entrada.drogaId ? contexto.drogas.get(entrada.drogaId) : undefined);
  const enJuego = (entrada: EntradaFilaLista) => {
    const droga = drogaDe(entrada);
    return entrada.presentacion === null && !entrada.omitida && droga !== undefined && mensajeUnidadIncompatible(contexto, entrada, droga) === null;
  };
  const duplicadas = new Set(detectarDuplicados(entradas.map((entrada) => ({ drogaId: enJuego(entrada) ? entrada.drogaId : null }))));

  return entradas.map((entrada, indice): EvaluacionFilaLista => {
    const base = { precioCanonico: null, costoUnitario: null, variacionPct: null, variacionAlta: false, mensaje: null };
    if (entrada.presentacion !== null) return { ...base, estado: "OMITIDA_PRESENTACION" };
    if (entrada.omitida) return { ...base, estado: "OMITIDA" };
    const droga = drogaDe(entrada);
    if (!droga) return { ...base, estado: "SIN_ASOCIAR" };
    const unidadIncompatible = mensajeUnidadIncompatible(contexto, entrada, droga);
    if (unidadIncompatible) return { ...base, estado: "OMITIDA_UNIDAD", mensaje: unidadIncompatible };

    const { precio, costoUnitario, mensaje } = evaluarPrecio(contexto, entrada, droga);
    const vigente = contexto.vigentePorDroga.get(droga.id) ?? null;
    const variacion = costoUnitario !== null && vigente ? variacionDe(costoUnitario, vigente.costoUnitario) : null;
    const resultado = { precioCanonico: precio, costoUnitario, variacionPct: variacion?.pct ?? null, variacionAlta: variacion?.alta ?? false, mensaje };

    if (duplicadas.has(indice)) return { ...resultado, estado: "DUPLICADA", mensaje: "La droga está en más de una fila de la lista: dejá solo una." };
    if (costoUnitario === null || precio === null || !entrada.unidadPrecioId) return { ...resultado, estado: "PRECIO_INVALIDO" };

    // R7a: compare with the alícuota the confirmation will store -- the row's, else the vigente's -- so an exempt row over a 21 % vigente is a new version.
    const plan = planVersionar({
      vigente: vigente
        ? { id: vigente.id, precioInformado: vigente.precioInformado, unidadPrecioId: vigente.unidadPrecioId, fechaPrecio: vigente.fechaPrecio, alicuotaIva: vigente.alicuotaIva }
        : null,
      nuevo: { precioInformado: precio, unidadPrecioId: entrada.unidadPrecioId, fechaPrecio: contexto.fechaLista, alicuotaIva: entrada.alicuotaIva ?? vigente?.alicuotaIva },
    });
    if (plan.tipo === "RECHAZAR") {
      return { ...resultado, estado: "MAS_ANTIGUA", mensaje: `Ya hay un precio de este proveedor con fecha ${formatFechaIso(vigente!.fechaPrecio)}, más nuevo que la lista.` };
    }
    if (plan.tipo === "SIN_CAMBIOS") return { ...resultado, estado: "SIN_CAMBIOS" };
    return { ...resultado, estado: "ASOCIADA" };
  });
}

export type ResumenEstados = Readonly<Record<EstadoFilaLista, number>>;

export function resumirEstados(evaluaciones: readonly Pick<EvaluacionFilaLista, "estado">[]): ResumenEstados {
  const resumen = Object.fromEntries(ESTADOS_FILA_LISTA.map((estado) => [estado, 0])) as Record<EstadoFilaLista, number>;
  for (const evaluacion of evaluaciones) resumen[evaluacion.estado] += 1;
  return resumen;
}

export interface FilaVistaPreviaLista {
  numeroFila: number;
  descripcion: string;
  precio: string | null;
  presentacion: string | null;
  drogaId: string | null;
  drogaNombre: string | null;
  via: ViaMatchDroga | null;
  unidadPrecioId: string | null;
  um: string | null;
  /** `Mi` (millar): the list priced 1000 u and `precio` is already divided by 1000. */
  porMillar: boolean;
  unidadListaId: string | null;
  alicuotaIva: string | null;
  vigente: VigenteParaLista | null;
  estado: EstadoFilaLista;
  variacionPct: string | null;
  variacionAlta: boolean;
  mensaje: string | null;
}

export interface HojaLibro {
  nombre: string;
  vacia: boolean;
}

export interface VistaPreviaLista {
  proveedor: { id: string; razonSocial: string };
  fechaLista: string;
  nombreArchivo: string;
  hashSha256: string;
  formato: FormatoLista;
  hojas: HojaLibro[];
  hoja: string;
  filasLeidas: number;
  descartadas: number;
  filas: FilaVistaPreviaLista[];
  /** All vigente costos of the proveedor so the browser can re-evaluate when the user picks another droga. */
  vigentes: VigenteParaLista[];
  resumen: ResumenEstados;
}

export function unidadPrecioInicial(tipoMagnitud: string, unidades: readonly UnidadParaLista[]): string | null {
  const codigo = unidadPrecioPorDefecto(tipoMagnitud as TipoMagnitudCosto);
  return unidades.find((u) => u.vigente && u.tipoMagnitud === tipoMagnitud && u.codigo === codigo)?.id ?? null;
}

/** Uses the list's own unit when stated (Catálogo, R16c), else the R6 magnitud default. */
export function unidadPrecioDeFila(
  fila: Pick<FilaVistaPreviaLista, "um" | "unidadListaId">,
  tipoMagnitud: string,
  unidades: readonly UnidadParaLista[],
): string | null {
  return fila.um !== null ? fila.unidadListaId : unidadPrecioInicial(tipoMagnitud, unidades);
}

export interface EntradaVistaPrevia {
  filas: readonly FilaListaLeida[];
  drogas: readonly DrogaParaLista[];
  aliases: readonly AliasDroga[];
  unidades: readonly UnidadParaLista[];
  vigentes: readonly VigenteParaLista[];
  fechaLista: string;
}

export function construirVistaPrevia(entrada: EntradaVistaPrevia): Pick<VistaPreviaLista, "filas" | "resumen"> {
  const drogas = new Map(entrada.drogas.map((droga) => [droga.id, droga]));
  const unidades = new Map(entrada.unidades.map((unidad) => [unidad.id, unidad]));
  const vigentePorDroga = new Map(entrada.vigentes.map((vigente) => [vigente.drogaId, vigente]));
  const contexto: ContextoEvaluacionLista = { fechaLista: entrada.fechaLista, drogas, unidades, vigentePorDroga };

  const candidatas = entrada.drogas.map((droga) => ({ id: droga.id, nombre: droga.nombre }));
  const idDeUnidad = (codigo: string | null | undefined) => (codigo ? (entrada.unidades.find((u) => u.vigente && u.codigo === codigo)?.id ?? null) : null);
  const emparejadas = entrada.filas.map((fila) => {
    const match = fila.presentacion === null ? resolverDroga(fila.descripcion, entrada.aliases, candidatas) : null;
    const droga = match ? drogas.get(match.drogaId) : undefined;
    const lista = { um: fila.unidadLista?.um ?? null, unidadListaId: idDeUnidad(fila.unidadLista?.codigo) };
    return { fila, match, droga, lista };
  });

  const entradas: EntradaFilaLista[] = emparejadas.map(({ fila, droga, lista }) => ({
    drogaId: droga?.id ?? null,
    // Format as es-AR input ("129,339") so `evaluarFilasLista` does not refuse "129.339" as ambiguous.
    precio: numeroParaInput(fila.precio),
    unidadPrecioId: droga ? unidadPrecioDeFila(lista, droga.tipoMagnitud, entrada.unidades) : null,
    omitida: false,
    presentacion: fila.presentacion,
    unidadListaId: lista.unidadListaId,
    alicuotaIva: fila.alicuotaIva ?? null,
  }));
  const evaluaciones = evaluarFilasLista(contexto, entradas);

  const filas = emparejadas.map(({ fila, match, droga, lista }, indice): FilaVistaPreviaLista => {
    const evaluacion = evaluaciones[indice]!;
    return {
      numeroFila: fila.numeroFila,
      descripcion: fila.descripcion,
      precio: fila.precio,
      presentacion: fila.presentacion,
      drogaId: droga?.id ?? null,
      drogaNombre: droga?.nombre ?? null,
      via: droga ? (match?.via ?? null) : null,
      unidadPrecioId: entradas[indice]!.unidadPrecioId,
      um: lista.um,
      porMillar: fila.unidadLista?.porMillar ?? false,
      unidadListaId: lista.unidadListaId,
      alicuotaIva: fila.alicuotaIva ?? null,
      vigente: droga ? (vigentePorDroga.get(droga.id) ?? null) : null,
      estado: evaluacion.estado,
      variacionPct: evaluacion.variacionPct,
      variacionAlta: evaluacion.variacionAlta,
      mensaje: evaluacion.mensaje,
    };
  });
  return { filas, resumen: resumirEstados(evaluaciones) };
}
