/**
 * In-memory preview of unsaved receta items using the same calculation path as `fichas.generar` (read-only).
 */
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { defineQuery } from "@/shared/usecase";
import { calcularLineasFicha, resolverFormulaBorrador } from "@/modules/elaboracion/application/calcular-lineas-ficha";
import { itemInput } from "@/modules/recetas/application/crear-receta";
import { mensajeNoFatal } from "@/modules/recetas/application/presupuestar-receta";
import type { LineaDeFichaToma } from "./get-toma-receta";
import type { UnidadDeConversion } from "@/shared/decimal/convertir-unidad";
import { getUnidadesBaseDeDrogas } from "../infrastructure/confirmacion-repository";
import { asignacionDeLinea, cargarPartidasPorDroga, esLineaPesable, partidasDeLinea } from "./partidas-para-pesar";

export type FichaPrevista = { ok: true; lineas: LineaDeFichaToma[] } | { ok: false; mensaje: string };

const previsualizarFichasInput = z.object({
  // Validated per item so one incomplete item does not hide the rest.
  items: z.array(z.unknown()).min(1, "La receta debe tener al menos un ítem."),
});

export type PrevisualizarFichasWireInput = z.input<typeof previsualizarFichasInput>;
type ItemBorrador = z.infer<typeof itemInput>;
type LineaSinPartidas = Omit<LineaDeFichaToma, "partidas" | "faltante"> & { unidad: UnidadDeConversion };

const MENSAJE_ITEM_INCOMPLETO = "Completá los datos del ítem para ver su ficha técnica.";

async function lineasDelItem(tx: Prisma.TransactionClient, tenantId: string, item: ItemBorrador): Promise<LineaSinPartidas[]> {
  const formula = await resolverFormulaBorrador(tx, tenantId, {
    formaFarmaceutica: item.formaFarmaceutica,
    cantidadUnidades: item.cantidadUnidades,
    fraccionDosisPorUnidad: item.fraccionDosisPorUnidad,
    cantidadTotal: item.cantidadTotal,
    unidadTotalId: item.unidadTotalId ?? null,
    componentes: item.componentes,
  });
  const lineas = await calcularLineasFicha(tx, tenantId, formula.item, formula.componentes);
  return lineas.map((l) => ({
    drogaId: l.drogaId,
    drogaNombre: l.drogaNombre,
    cantidadTeorica: l.cantidadTeorica ? l.cantidadTeorica.toString() : null,
    excesoAplicado: l.excesoAplicado.toString(),
    cantidadAPesar: l.cantidadAPesar ? l.cantidadAPesar.toString() : null,
    unidadSimbolo: l.unidadSimbolo,
    esEnraseManual: l.esEnraseManual,
    orden: l.orden,
    prescripcion: l.prescripcion ?? null,
    unidad: { factorABase: l.unidadMedida.factorABase.toString(), tipoMagnitud: l.unidadMedida.tipoMagnitud },
  }));
}

export const previsualizarFichasQuery = defineQuery({
  name: "preparaciones.toma.previsualizarFichas",
  permiso: "preparaciones.iniciar",
  input: previsualizarFichasInput,
  handler: async ({ tx, session, input }): Promise<FichaPrevista[]> => {
    const porItem: ({ ok: true; lineas: LineaSinPartidas[] } | { ok: false; mensaje: string })[] = [];
    for (const crudo of input.items) {
      const item = itemInput.safeParse(crudo);
      if (!item.success) {
        porItem.push({ ok: false, mensaje: MENSAJE_ITEM_INCOMPLETO });
        continue;
      }
      try {
        porItem.push({ ok: true, lineas: await lineasDelItem(tx, session.tenantId, item.data) });
      } catch (error) {
        const mensaje = mensajeNoFatal(error);
        if (mensaje === null) throw error;
        porItem.push({ ok: false, mensaje });
      }
    }

    const partidasPorDroga = await cargarPartidasPorDroga(
      tx,
      session.tenantId,
      porItem.flatMap((p) => (p.ok ? p.lineas.filter(esLineaPesable).map((l) => l.drogaId) : [])),
    );
    const unidadesStock = await getUnidadesBaseDeDrogas(
      tx,
      session.tenantId,
      porItem.flatMap((p) => (p.ok ? p.lineas.filter(esLineaPesable).map((l) => l.drogaId) : [])),
    );
    return porItem.map((p) =>
      p.ok
        ? {
            ok: true,
            lineas: p.lineas.map(({ unidad, ...linea }) => {
              const unidadStock = unidadesStock.get(linea.drogaId);
              const asignacion = unidadStock ? asignacionDeLinea(partidasPorDroga, { ...linea, unidad, unidadStock }) : null;
              return asignacion ? { ...linea, partidas: asignacion.partidas, faltante: asignacion.faltante } : { ...linea, partidas: partidasDeLinea(partidasPorDroga, linea), faltante: null };
            }),
          }
        : p,
    );
  },
});

export async function previsualizarFichas(input: PrevisualizarFichasWireInput): Promise<FichaPrevista[]> {
  return previsualizarFichasQuery.execute(input);
}
