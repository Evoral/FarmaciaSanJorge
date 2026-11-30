/**
 * Generates a new `ficha_tecnica` version under an `item_receta` row lock (`ficha_tecnica` and `linea_pesaje` are
 * immutable via DB grants/trigger). Refuses when a live preparación exists (`CONFIRMADA` cannot be duplicated;
 * `INICIADA` holds stock on the current version per `openspec/specs/reserva-stock-preparacion/spec.md` R20).
 */
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { defineCommand } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import type { ComponenteInput, ItemRecetaInput } from "../domain/calcular-ficha-tecnica";
import { mismasLineasPesaje } from "../domain/ficha-no-generable";
import { siguienteVersionFicha } from "../domain/version";
import { unidadesDelItem } from "@/modules/preparaciones/domain/excipiente-por-unidad";
import {
  lockItemRecetaParaFicha,
  getItemParaFicha,
  getComponentesParaFicha,
  getLineasUltimaFicha,
  getMaxVersionFicha,
  estadoPreparacionVivaDeItem,
  insertFichaConLineas,
  trasladarBorradoresDeFicha,
} from "../infrastructure/ficha-repository";
import { calcularLineasFicha, type LineaFichaCalculada } from "./calcular-lineas-ficha";
import type { ItemParaFicha } from "../infrastructure/ficha-repository";

const generarFichaTecnicaInput = z.object({
  itemRecetaId: uuid,
  soloSiDesactualizada: z.boolean().default(false),
});

export interface GenerarFichaTecnicaInput {
  itemRecetaId: string;
  /** Skip the insert when the latest version already has these exact lines. */
  soloSiDesactualizada?: boolean;
}

export interface GenerarFichaTecnicaOutput {
  id: string;
  version: number;
  /** `false` only with `soloSiDesactualizada` and an unchanged formula: `id`/`version` are then the existing latest ficha's. */
  generada: boolean;
  lineas: Array<{
    drogaId: string;
    drogaNombre: string;
    cantidadTeorica: string | null;
    excesoAplicado: string;
    cantidadAPesar: string | null;
    esEnraseManual: boolean;
    orden: number;
  }>;
}

export const generarFichaTecnicaCommand = defineCommand({
  name: "fichas.generar",
  permiso: "fichas.generar",
  input: generarFichaTecnicaInput,
  audit: {
    skip: true,
    reason:
      "INV-A01 / plan §14: generar (o regenerar) una ficha técnica no tiene efecto sobre stock ni el libro recetario y está explícitamente excluida de la auditoría (fichas técnicas y cotizaciones nunca se auditan).",
  },
  handler: async ({ tx, session, input }) => {
    const locked = await lockItemRecetaParaFicha(tx, session.tenantId, input.itemRecetaId);
    if (!locked) throw new NotFoundError("Ítem de receta no encontrado.");

    const item = await getItemParaFicha(tx, session.tenantId, input.itemRecetaId);
    if (!item) throw new NotFoundError("Ítem de receta no encontrado.");

    const viva = await estadoPreparacionVivaDeItem(tx, session.tenantId, input.itemRecetaId);
    if (viva === "CONFIRMADA") {
      throw new DomainError("Este ítem ya tiene una preparación confirmada: no se pueden generar nuevas versiones de su ficha técnica.");
    }
    if (viva === "INICIADA") {
      throw new DomainError("Este ítem tiene stock reservado (una preparación en curso): liberá la reserva antes de generar una nueva versión de su ficha técnica.");
    }

    const lineas = await calcularLineasDeItemEnTx(tx, session.tenantId, item);

    if (input.soloSiDesactualizada) {
      const ultima = await getLineasUltimaFicha(tx, session.tenantId, input.itemRecetaId);
      if (ultima && mismasLineasPesaje(lineas, ultima.lineas)) {
        return { output: { id: ultima.id, version: ultima.version, generada: false, lineas: aSalida(lineas) } };
      }
    }

    const maxVersion = await getMaxVersionFicha(tx, session.tenantId, input.itemRecetaId);
    const nueva = await insertFichaConLineas(tx, {
      tenantId: session.tenantId,
      itemRecetaId: input.itemRecetaId,
      version: siguienteVersionFicha(maxVersion),
      generadaPorId: session.usuario.id,
      lineas,
    });
    // Editing the receta must not lose what the toma workspace had typed for the previous version.
    await trasladarBorradoresDeFicha(tx, {
      tenantId: session.tenantId,
      fichaNuevaId: nueva.id,
      porUnidadValido: unidadesDelItem({
        formaFarmaceutica: item.formaFarmaceutica,
        cantidadUnidades: item.cantidadUnidades,
        fraccionDosisPorUnidad: item.fraccionDosisPorUnidad.toString(),
      }) !== null,
    });

    return { output: { id: nueva.id, version: nueva.version, generada: true, lineas: aSalida(lineas) } };
  },
});

/** Computes lines for a saved item inside the caller's tx; shared with `evaluarFichaDeItemEnTx` so vigencia matches generation. */
export async function calcularLineasDeItemEnTx(tx: Prisma.TransactionClient, tenantId: string, item: ItemParaFicha): Promise<LineaFichaCalculada[]> {
  const componentesDb = await getComponentesParaFicha(tx, tenantId, item.id);
  const itemInput: ItemRecetaInput = {
    formaFarmaceutica: item.formaFarmaceutica,
    cantidadTotal: item.cantidadTotal,
    unidadTotal: item.unidadTotal,
    cantidadUnidades: item.cantidadUnidades,
    fraccionDosisPorUnidad: item.fraccionDosisPorUnidad,
  };
  const componentesInput: ComponenteInput[] = componentesDb.map((c) => ({
    drogaId: c.drogaId,
    drogaNombre: c.drogaNombre,
    cantidad: c.cantidad,
    unidadMedida: c.unidadMedida,
    modoExpresion: c.modoExpresion,
    unidadReferencia: c.unidadReferencia,
    posicion: c.posicion,
  }));
  return calcularLineasFicha(tx, tenantId, itemInput, componentesInput);
}

function aSalida(lineas: Awaited<ReturnType<typeof calcularLineasFicha>>): GenerarFichaTecnicaOutput["lineas"] {
  return lineas.map((l) => ({
    drogaId: l.drogaId,
    drogaNombre: l.drogaNombre,
    cantidadTeorica: l.cantidadTeorica ? l.cantidadTeorica.toString() : null,
    excesoAplicado: l.excesoAplicado.toString(),
    cantidadAPesar: l.cantidadAPesar ? l.cantidadAPesar.toString() : null,
    esEnraseManual: l.esEnraseManual,
    orden: l.orden,
  }));
}

export async function generarFichaTecnica(input: GenerarFichaTecnicaInput): Promise<GenerarFichaTecnicaOutput> {
  return generarFichaTecnicaCommand.execute(input);
}
