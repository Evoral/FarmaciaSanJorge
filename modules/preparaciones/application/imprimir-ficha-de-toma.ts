/**
 * Renders the ficha técnica PDF from the toma workspace with bench weights per lot for purity/U.I.-corrected lines
 * (openspec/specs/unidad-internacional/spec.md UI6/UI7): CONFIRMADA uses egresos, INICIADA uses reservas,
 * and unreserved uses draft lots (if sufficient) or the automatic split. Read-only; stored ficha never changes.
 */
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { defineQuery } from "@/shared/usecase";
import { uuid } from "@/shared/validation";
import { dec } from "@/shared/decimal";
import { convertirCantidad, mismaMagnitud } from "@/shared/decimal/convertir-unidad";
import { formatNumero } from "@/shared/format/cantidad";
import { valorPotencia } from "@/shared/format/potencia";
import { getFichaParaImprimirEnTx, type FichaParaImprimir } from "@/modules/elaboracion/application/get-ficha-para-imprimir";
import {
  renderFichaTecnicaPdf,
  type FichaTecnicaPdfResult,
  type LotePesadaImprimir,
  type PesadaDeLineaImprimir,
} from "@/modules/elaboracion/application/imprimir-ficha-tecnica-pdf";
import type { PesoFisico } from "../domain/excipiente-por-unidad";
import { POTENCIA_SIN_CORRECCION } from "../domain/potencia";
import { partidasCompatiblesConLinea, repartirLinea } from "../domain/reparto-linea";
import { getPreparacionVivaDeFicha } from "../infrastructure/preparacion-repository";
import { getBorradoresDeFicha } from "../infrastructure/borrador-repository";
import { getLineasParaPreparacion, getPartidasFrescas, listEgresosDeLineasDePreparacion } from "../infrastructure/confirmacion-repository";
import { listReservasDePreparacion } from "../infrastructure/reserva-repository";
import type { LineaParaPantalla } from "../infrastructure/confirmacion-repository";
import { cargarPartidasPorDroga, esLineaPesable } from "./partidas-para-pesar";

export function textoFactorLote(potencia: string | null | undefined, actividad: string | null | undefined): string | null {
  if (actividad !== null && actividad !== undefined) return `${formatNumero(actividad)} U.I./g`;
  if (potencia !== null && potencia !== undefined && !dec(potencia).equals(POTENCIA_SIN_CORRECCION)) return valorPotencia(potencia);
  return null;
}

function pesadaPorLotes(lotes: LotePesadaImprimir[]): PesadaDeLineaImprimir | null {
  const conCantidad = lotes.filter((l) => !dec(l.cantidad).isZero());
  return conCantidad.some((l) => l.factor !== null) ? { tipo: "LOTES", lotes: conCantidad } : null;
}

function agrupar<T>(filas: readonly T[], clave: (fila: T) => string): Map<string, T[]> {
  const porClave = new Map<string, T[]>();
  for (const fila of filas) porClave.set(clave(fila), [...(porClave.get(clave(fila)) ?? []), fila]);
  return porClave;
}

const imprimirFichaDeTomaInput = z.object({ fichaId: uuid });

export const imprimirFichaDeTomaQuery = defineQuery({
  name: "preparaciones.toma.imprimirFicha",
  permiso: "fichas.imprimir",
  input: imprimirFichaDeTomaInput,
  handler: async ({ tx, session, input }) => getFichaYPesadaDeTomaEnTx(tx, session.tenantId, input.fichaId),
});

/** Runs inside the caller's authorized `fichas.imprimir` transaction. */
export async function getFichaYPesadaDeTomaEnTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  fichaId: string,
): Promise<{ ficha: FichaParaImprimir; pesada: Map<number, PesadaDeLineaImprimir> }> {
  const todas = await getLineasParaPreparacion(tx, tenantId, fichaId);
  const lineas = todas.filter(esLineaPesable);
  const enrases = todas.filter((l) => l.esEnraseManual);
  const preparacion = await getPreparacionVivaDeFicha(tx, tenantId, fichaId);
  const pesada = new Map<number, PesadaDeLineaImprimir>();
  const poner = (linea: LineaParaPantalla, valor: PesadaDeLineaImprimir | null) => {
    if (valor) pesada.set(linea.orden, valor);
  };
  // The enrase typed at the bench: what the ficha shows instead of "Enrase manual" (null = blank to fill in by hand).
  const ponerEnrase = (linea: LineaParaPantalla, cantidad: string | null, unidadSimbolo: string) =>
    poner(linea, { tipo: "MANUAL", cantidad, unidadSimbolo, etiqueta: "Enrase" });
  const totalEnStock = (filas: readonly { cantidad: string }[]) => (filas.length > 0 ? filas.reduce((suma, f) => suma.plus(f.cantidad), dec(0)).toString() : null);

  if (preparacion?.estado === "CONFIRMADA") {
    const porLinea = agrupar(await listEgresosDeLineasDePreparacion(tx, tenantId, preparacion.id), (e) => e.lineaPesajeId);
    for (const linea of lineas) {
      const egresos = porLinea.get(linea.id) ?? [];
      if (egresos.some((e) => e.equivalenciaManual)) {
        const total = egresos.reduce((suma, e) => suma.plus(e.cantidad), dec(0));
        poner(linea, { tipo: "MANUAL", cantidad: total.toString(), unidadSimbolo: linea.unidadStock.simbolo });
        continue;
      }
      poner(
        linea,
        pesadaPorLotes(
          egresos.map((e) => ({ lote: e.lote, cantidad: e.cantidad, unidadSimbolo: e.unidadSimbolo, factor: textoFactorLote(e.potenciaAplicada, e.actividadAplicada) })),
        ),
      );
    }
    for (const linea of enrases) ponerEnrase(linea, totalEnStock(porLinea.get(linea.id) ?? []), linea.unidadStock.simbolo);
    return { ficha: await getFichaParaImprimirEnTx(tx, tenantId, fichaId), pesada };
  }

  if (preparacion) {
    const reservas = await listReservasDePreparacion(tx, tenantId, preparacion.id);
    const partidas = new Map(
      (await getPartidasFrescas(tx, tenantId, [...new Set(reservas.map((r) => r.partidaId))], preparacion.id)).map((p) => [p.id, p]),
    );
    const porLinea = agrupar(reservas, (r) => r.lineaPesajeId);
    for (const linea of lineas) {
      const deLinea = porLinea.get(linea.id) ?? [];
      const manual = deLinea.find((r) => r.equivalenciaManual);
      if (manual) {
        poner(linea, { tipo: "MANUAL", cantidad: manual.cantidadManual, unidadSimbolo: linea.unidadStock.simbolo });
        continue;
      }
      const lotes: LotePesadaImprimir[] = [];
      for (const r of deLinea) {
        const p = partidas.get(r.partidaId);
        if (p) lotes.push({ lote: p.lote, cantidad: r.cantidad, unidadSimbolo: linea.unidadStock.simbolo, factor: textoFactorLote(p.potenciaDeclarada, p.actividadDeclarada) });
      }
      poner(linea, pesadaPorLotes(lotes));
    }
    for (const linea of enrases) ponerEnrase(linea, totalEnStock(porLinea.get(linea.id) ?? []), linea.unidadStock.simbolo);
    return { ficha: await getFichaParaImprimirEnTx(tx, tenantId, fichaId), pesada };
  }

  const borradores = await getBorradoresDeFicha(tx, tenantId, fichaId);
  for (const linea of enrases) ponerEnrase(linea, borradores.get(linea.id)?.cantidadManual ?? null, linea.unidadSimbolo);
  const partidasPorDroga = await cargarPartidasPorDroga(tx, tenantId, lineas.map((l) => l.drogaId));
  // Without a preparación the excipiente is the draft's weight minus what these lots weigh.
  const pesosFisicos = new Map<number, PesoFisico>();
  for (const linea of lineas) {
    const tipoMagnitud = linea.unidad.tipoMagnitud;
    const esActividad = tipoMagnitud === "ACTIVIDAD";
    const compatibles = partidasCompatiblesConLinea(partidasPorDroga.porDroga.get(linea.drogaId)?.consumo ?? [], tipoMagnitud);
    const borrador = borradores.get(linea.id);
    if (linea.seDosificaEnUi && compatibles.length === 0) {
      poner(linea, { tipo: "MANUAL", cantidad: borrador?.cantidadManual ?? null, unidadSimbolo: linea.unidadStock.simbolo });
      if (borrador?.cantidadManual) pesosFisicos.set(linea.orden, { cantidad: borrador.cantidadManual, unidad: linea.unidadStock });
      continue;
    }
    if (!esActividad && !mismaMagnitud(linea.unidad, linea.unidadStock)) continue;
    const requerida = esActividad ? dec(linea.cantidadAPesar!) : convertirCantidad(dec(linea.cantidadAPesar!), linea.unidad, linea.unidadStock);
    // Use draft lots (in consumption order) when they cover the línea; otherwise fall back to the automatic split.
    const elegidas = compatibles.filter((p) => borrador?.partidaIds.includes(p.id));
    const porEleccion = elegidas.length > 0 ? repartirLinea(elegidas, requerida, partidasPorDroga.jornada, false, linea.unidadStock) : null;
    const reparto = porEleccion?.ok ? porEleccion : repartirLinea(compatibles, requerida, partidasPorDroga.jornada, false, linea.unidadStock);
    if (!reparto.ok) continue;
    pesosFisicos.set(linea.orden, { cantidad: reparto.totalFisico, unidad: linea.unidadStock });
    const porId = new Map(compatibles.map((p) => [p.id, p]));
    poner(
      linea,
      pesadaPorLotes(
        reparto.partes.map((parte) => {
          const p = porId.get(parte.partidaId)!;
          return { lote: p.lote, cantidad: parte.cantidad.toString(), unidadSimbolo: linea.unidadStock.simbolo, factor: textoFactorLote(p.potenciaDeclarada, p.actividadDeclarada) };
        }),
      ),
    );
  }
  return { ficha: await getFichaParaImprimirEnTx(tx, tenantId, fichaId, pesosFisicos), pesada };
}

export async function imprimirFichaDeTomaPdf(fichaId: string): Promise<FichaTecnicaPdfResult> {
  const { ficha, pesada } = await imprimirFichaDeTomaQuery.execute({ fichaId });
  return renderFichaTecnicaPdf(ficha, pesada);
}
