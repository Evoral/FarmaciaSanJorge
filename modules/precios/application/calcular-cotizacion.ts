/**
 * INV-R02: read-only costing (no stock/recetario writes, no `FOR UPDATE` locks, no reservations).
 * Shares `cotizarLineas` with in-memory receta presupuesto (openspec/specs/presupuesto-receta/spec.md).
 */
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { defineCommand } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { ESTADO_RECETA_LABELS } from "@/shared/labels/enum-labels";
import { uuid } from "@/shared/validation";
import { esRecetaEnCurso } from "@/modules/recetas/domain/receta";
import { getItemParaCotizar, getUltimaFichaConLineas, insertCotizacion } from "../infrastructure/cotizacion-repository";
import { getReglaVigente } from "../infrastructure/regla-precio-repository";
import { CotizacionNoCalculableError, cotizarLineas, type LineaACostear } from "./cotizar-lineas";

const calcularCotizacionInput = z.object({ itemRecetaId: uuid });

export interface CalcularCotizacionInput {
  itemRecetaId: string;
}

export interface CalcularCotizacionOutput {
  id: string;
  costoInsumos: string;
  costoInsumosConIva: string;
  margenAplicado: string;
  precioMinimoAplicado: boolean;
  precioFinal: string;
  esParcial: boolean;
  esIncompleta: boolean;
  calculadaEn: string;
}

export const calcularCotizacionCommand = defineCommand({
  name: "cotizaciones.calcular",
  permiso: "cotizaciones.calcular",
  input: calcularCotizacionInput,
  audit: {
    skip: true,
    reason:
      "INV-A01 / plan §14: cotizaciones están explícitamente excluidas de la auditoría, igual que las fichas técnicas -- ver modules/elaboracion/application/generar-ficha-tecnica.ts para el mismo razonamiento aplicado a fichas.",
  },
  handler: async ({ tx, session, input }) => {
    const item = await getItemParaCotizar(tx, session.tenantId, input.itemRecetaId);
    if (!item) throw new NotFoundError("Ítem de receta no encontrado.");

    if (!esRecetaEnCurso(item.recetaEstado)) {
      throw new DomainError(
        `La receta ya no está en curso (${ESTADO_RECETA_LABELS[item.recetaEstado]}): su cotización no se puede recalcular.`,
      );
    }

    const ficha = await getUltimaFichaConLineas(tx, session.tenantId, input.itemRecetaId);
    if (!ficha) {
      throw new CotizacionNoCalculableError("SIN_FICHA", "Este ítem no tiene ficha técnica generada todavía. Generá la ficha técnica antes de cotizar.");
    }

    const regla = await getReglaVigente(tx, session.tenantId);
    if (!regla) {
      throw new CotizacionNoCalculableError(
        "SIN_REGLA_PRECIO",
        "No hay una regla de precio configurada. Pedile a un administrador que configure las reglas de precio antes de cotizar.",
      );
    }

    const lineasInput: LineaACostear[] = ficha.lineas.map((l) => ({
      drogaId: l.drogaId,
      drogaNombre: l.drogaNombre,
      unidadSimbolo: l.unidadSimbolo,
      unidad: l.unidad,
      cantidadAPesar: l.cantidadAPesar,
      esEnraseManual: l.esEnraseManual,
      orden: l.orden,
    }));

    const resultado = await cotizarLineas(tx, session.tenantId, lineasInput, regla);

    const nueva = await insertCotizacion(tx, {
      tenantId: session.tenantId,
      itemRecetaId: input.itemRecetaId,
      costoInsumos: resultado.costoInsumos.toString(),
      costoInsumosConIva: resultado.costoInsumosConIva.toString(),
      margenAplicado: resultado.margenAplicado.toString(),
      precioMinimoAplicado: resultado.precioMinimoAplicado,
      precioFinal: resultado.precioFinal.toString(),
      reglaPrecioId: regla.id,
      esParcial: resultado.esParcial,
      esIncompleta: resultado.esIncompleta,
      // CotizacionDetalle only holds JSON-safe primitives/arrays/objects; cast needed for Prisma's InputJsonObject.
      detalle: resultado.detalle as unknown as Prisma.InputJsonValue,
      calculadaPorId: session.usuario.id,
    });

    return {
      output: {
        id: nueva.id,
        costoInsumos: resultado.costoInsumos.toString(),
        costoInsumosConIva: resultado.costoInsumosConIva.toString(),
        margenAplicado: resultado.margenAplicado.toString(),
        precioMinimoAplicado: resultado.precioMinimoAplicado,
        precioFinal: resultado.precioFinal.toString(),
        esParcial: resultado.esParcial,
        esIncompleta: resultado.esIncompleta,
        calculadaEn: nueva.calculadaEn.toISOString(),
      },
    };
  },
});

export async function calcularCotizacionItem(input: CalcularCotizacionInput): Promise<CalcularCotizacionOutput> {
  return calcularCotizacionCommand.execute(input);
}
