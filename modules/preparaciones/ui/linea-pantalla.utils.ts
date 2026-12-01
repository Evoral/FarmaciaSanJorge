import type { DatosConfirmacion, LineaPantalla } from "@/modules/preparaciones/application/datos-confirmacion";
import { requiereMotivoAperturaAdicional } from "@/modules/preparaciones/domain/apertura-adicional";
import { partidasCompatiblesConLinea, repartirLinea } from "@/modules/preparaciones/domain/reparto-linea";
import { bajoLaBalanza, evaluarPesada, precisionDeLinea, sugerenciaPesadaReal, unidadDePesada, type EvaluacionPesada } from "@/modules/preparaciones/domain/pesada-real";
import { ordenarParaConsumo } from "@/modules/stock/domain/reparto";
import { Decimal } from "@/shared/decimal";
import { numeroONull, numeroParaInput } from "@/shared/decimal/numero-ingresado";
import { convertirCantidad, mismaMagnitud } from "@/shared/decimal/convertir-unidad";

/** `"elegir"` = partidas differ in purity and none is checked yet (R25); `null` = enrase quantity not typed. */
export type PlanDeLinea =
  | { ok: true; partes: { partidaId: string; cantidad: string }[]; /** Physical, droga's unidad base. */ totalFisico: string; requiereMotivo: boolean }
  | { ok: false; faltante: string }
  | "elegir"
  | null;

/** Matches server parsing (`interpretarNumero`: comma decimals); `null` unless finite > 0. */
export function cantidadValida(texto: string | undefined): Decimal | null {
  const numero = numeroONull(texto);
  if (numero === null) return null;
  const valor = new Decimal(numero);
  return valor.isFinite() && valor.greaterThan(0) ? valor : null;
}

/** Computes display plan matching server rules (active terms vs manual enrase, openspec/specs/pesada-real/spec.md). */
export function planDeLinea(
  linea: LineaPantalla,
  cantidadManual: string | undefined,
  elegidas: readonly string[],
  jornada: string,
  equivalenciaManual = false,
): PlanDeLinea {
  const esManual = linea.esEnraseManual || equivalenciaManual;
  const esActividad = linea.unidad.tipoMagnitud === "ACTIVIDAD";
  const elegiblesDisponibles = esManual ? linea.partidasElegibles : partidasCompatiblesConLinea(linea.partidasElegibles, linea.unidad.tipoMagnitud);
  const candidatas = elegiblesDisponibles.filter((p) => elegidas.includes(p.id));
  if (candidatas.length === 0 && elegiblesDisponibles.length > 0) return "elegir";
  if (!esActividad && !equivalenciaManual && !mismaMagnitud(linea.unidad, linea.unidadStock)) return null;
  let requerida: Decimal;
  if (esManual) {
    const cantidad = cantidadValida(cantidadManual);
    if (!cantidad) return null;
    requerida = equivalenciaManual ? cantidad : convertirCantidad(cantidad, linea.unidad, linea.unidadStock);
  } else {
    if (!linea.cantidadAPesar) return null;
    requerida = esActividad ? new Decimal(linea.cantidadAPesar) : convertirCantidad(new Decimal(linea.cantidadAPesar), linea.unidad, linea.unidadStock);
  }
  const resultado = repartirLinea(candidatas, requerida, jornada, esManual, linea.unidadStock);
  if (!resultado.ok) {
    const faltante = esActividad || equivalenciaManual ? resultado.faltante : convertirCantidad(resultado.faltante, linea.unidadStock, linea.unidad);
    return { ok: false, faltante: faltante.toFixed() };
  }
  const usadas = new Set(resultado.partes.map((p) => p.partidaId));
  return {
    ok: true,
    partes: resultado.partes.map((p) => ({ partidaId: p.partidaId, cantidad: p.cantidad.toString() })),
    totalFisico: resultado.totalFisico.toString(),
    requiereMotivo: requiereMotivoAperturaAdicional(
      elegiblesDisponibles.map((p) => ({
        ...p,
        potenciaDeclarada: esManual ? null : p.potenciaDeclarada,
        actividadDeclarada: esManual ? null : p.actividadDeclarada,
        elegida: usadas.has(p.id),
      })),
      requerida,
      jornada,
      linea.unidadStock,
    ),
  };
}

export function lotesPorDefecto(linea: LineaPantalla, jornada: string): string[] {
  if (linea.reserva?.partidaIds.length) return linea.reserva.partidaIds;
  if (linea.propuesta?.length) return linea.propuesta.map((p) => p.partidaId);
  const compatibles = partidasCompatiblesConLinea(linea.partidasElegibles, linea.unidad.tipoMagnitud);
  const pool = compatibles.length > 0 ? compatibles : linea.partidasElegibles;
  const primera = ordenarParaConsumo(pool, jornada).find((p) => new Decimal(p.cantidadDisponible).greaterThan(0));
  return primera ? [primera.id] : [];
}

export type UnidadDeLinea = LineaPantalla["unidad"];

/** Línea unit -> mg for a mass (the pesada real is typed in mg); 1 otherwise. GRAMO is MASA's base (factor 1). */
export function factorAMg(unidad: UnidadDeLinea): Decimal {
  return unidad.tipoMagnitud === "MASA" ? new Decimal(unidad.factorABase).times(1000) : new Decimal(1);
}

export function cantidadRealParaServidor(valor: string | undefined, unidad: UnidadDeLinea): string {
  if (!valor || valor.trim().length === 0) return "";
  const d = cantidadValida(valor);
  if (!d) return valor.trim();
  // Comma decimal: the server reads "2.001" as ambiguous thousands (interpretarNumero).
  return unidad.tipoMagnitud === "MASA" ? numeroParaInput(d.dividedBy(factorAMg(unidad)).toString()) : valor.trim();
}

export function cantidadRealDesdeServidor(valor: Decimal | string | null | undefined, unidad: UnidadDeLinea): string {
  if (valor === null || valor === undefined) return "";
  const d = typeof valor === "string" ? cantidadValida(valor) : valor;
  if (!d) return "";
  return numeroParaInput(d.times(factorAMg(unidad)).toString());
}

export interface PesadaDeLinea {
  esperada: Decimal;
  sugerida: string;
  /** Expected weight is below one balance division (openspec/changes/lotes-elaborados). */
  bajoLaBalanza: boolean;
  /** Droga requests suggesting a diluted lot above the balance too when the plan uses no dilución yet. */
  sugerirDilucion: boolean;
  evaluacion: EvaluacionPesada | null;
}

export function pesadaDeLinea(
  linea: LineaPantalla,
  plan: PlanDeLinea,
  real: string | undefined,
  datos: DatosConfirmacion,
  equivalenciaManual = false,
): PesadaDeLinea | null {
  if (linea.esEnraseManual || equivalenciaManual || plan === null || plan === "elegir" || !plan.ok) return null;
  const unidadPesada = unidadDePesada(linea.unidad, linea.unidadStock);
  const esActividad = linea.unidad.tipoMagnitud === "ACTIVIDAD";
  const factor = factorAMg(unidadPesada);
  const precision = precisionDeLinea(unidadPesada, datos.pesada.precisionBalanza);
  const precisionAjustada = precision ? precision.times(factor) : null;
  const esperadaEnUnidad = esActividad ? new Decimal(plan.totalFisico) : convertirCantidad(new Decimal(plan.totalFisico), linea.unidadStock, linea.unidad);
  const esperada = esperadaEnUnidad.times(factor);
  const sugerida = numeroParaInput(sugerenciaPesadaReal(esperadaEnUnidad, precision).times(factor).toFixed());
  const valor = cantidadValida(real ?? sugerida);
  const bajo = bajoLaBalanza(esperadaEnUnidad, precision);
  const usaDilucion = plan.partes.some((parte) => linea.partidasElegibles.some((p) => p.id === parte.partidaId && p.esDilucion));
  const sugerirDilucion = !bajo && linea.sugerirDilucion === true && !usaDilucion;
  return { esperada, sugerida, bajoLaBalanza: bajo, sugerirDilucion, evaluacion: valor ? evaluarPesada(valor, esperada, datos.pesada.toleranciaPorcentaje, precisionAjustada) : null };
}
