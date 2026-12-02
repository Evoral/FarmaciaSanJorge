import { Decimal } from "@/shared/decimal";
import { formatNumero, formatStockEntero } from "@/shared/format/cantidad";
import { formatPotencia } from "@/shared/format/potencia";
import { formatVencimientoLote } from "@/shared/format/fecha";
import { estadoVencimientoPartida } from "@/modules/stock/domain/vencimiento-partida";
import type { DatosConfirmacion, LineaPantalla } from "../../application/datos-confirmacion";
import { cantidadExcipienteAPesar, pesoDeDrogas, type ExcipienteAPesar, type LineaConPeso, type PesoFisico } from "../../domain/excipiente-por-unidad";
import { cantidadValida, type PlanDeLinea } from "../linea-pantalla.utils";
import type { PesajeContexto } from "./pesaje-contexto";

/** Each línea with what its chosen lots weigh (the "A pesar" physical total), so the excipiente subtracts that, not the active. */
export function lineasConPesoFisico(lineas: readonly LineaPantalla[], planes: readonly PlanDeLinea[]): (LineaPantalla & { pesoFisico: PesoFisico | null })[] {
  return lineas.map((linea, i) => {
    const plan = planes[i];
    const ok = plan !== null && plan !== undefined && plan !== "elegir" && plan.ok;
    return { ...linea, pesoFisico: ok ? { cantidad: plan.totalFisico, unidad: linea.unidadStock } : null };
  });
}

export function excipienteAPesar(excipiente: NonNullable<PesajeContexto["excipiente"]>, lineas: readonly LineaConPeso[]): ExcipienteAPesar | null {
  const cantidad = cantidadValida(excipiente.cantidad);
  const elegido = excipiente.opciones.find((o) => o.id === excipiente.drogaId);
  if (cantidad === null || !elegido) return null;
  return cantidadExcipienteAPesar({
    cantidad,
    unidades: excipiente.porUnidad ? excipiente.unidades : null,
    pesoDrogas: pesoDeDrogas(lineas),
    unidad: elegido.unidad,
  });
}

export function faltanteDeStock(disponible: string, requerido: Decimal | null): Decimal | null {
  if (!requerido || !requerido.greaterThan(0)) return null;
  const falta = requerido.minus(new Decimal(disponible));
  return falta.greaterThan(0) ? falta : null;
}

/** Elaborated lots lead with `nombreElaborado` (which already states purity, so purity is omitted). */
export function etiquetaLote(p: LineaPantalla["partidasElegibles"][number], conPureza: boolean, datos: DatosConfirmacion): string {
  const partes = [...(p.nombreElaborado ? [p.nombreElaborado] : []), p.lote, `${formatStockEntero(p.cantidadDisponible, p.unidadSimbolo)} disp.`];
  if (conPureza && !p.nombreElaborado) {
    partes.push(
      p.actividadDeclarada != null
        ? `${formatNumero(p.actividadDeclarada)} U.I./g`
        : formatPotencia(p.potenciaDeclarada),
    );
  }
  if (p.fechaApertura) partes.push("abierta");
  if (p.fechaVencimiento && estadoVencimientoPartida(p.fechaVencimiento, datos.jornadaActual, datos.diasAlertaVencimiento) === "POR_VENCER") {
    partes.push(`vence ${formatVencimientoLote(p.fechaVencimiento)}`);
  }
  return partes.join(" · ");
}
