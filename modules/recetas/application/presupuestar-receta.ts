/**
 * In-memory price preview for a receta draft (openspec/specs/presupuesto-receta/spec.md).
 * Items are costed cumulatively in order so shared stock is not double-counted; read-only (no ficha, lock, or reservation).
 */
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { can } from "@/shared/auth/authorize";
import { requireSession } from "@/shared/auth/session";
import { defineQuery } from "@/shared/usecase";
import { DomainError, ValidationError } from "@/shared/errors";
import { calcularLineasFicha, resolverFormulaBorrador } from "@/modules/elaboracion/application/calcular-lineas-ficha";
import {
  cargarReglaPrecioVigente,
  costearItemsAcumulado,
  cotizarItemsAcumulado,
  type LineaACostear,
} from "@/modules/precios/application/cotizar-lineas";
import {
  MENSAJE_SIN_REGLA_PRECIO,
  armarPresupuesto,
  faltantesDeReceta,
  presupuestoItemDesdeCotizacion,
  type OpcionesPresupuesto,
} from "../domain/presupuesto";
import type { Presupuesto, PresupuestoItem } from "../domain/presupuesto";
import { itemInput } from "./crear-receta";

export type { Presupuesto, PresupuestoItem };

const presupuestarRecetaInput = z.object({
  items: z.array(itemInput).min(1, "La receta debe tener al menos un ítem."),
});

export type PresupuestarRecetaWireInput = z.input<typeof presupuestarRecetaInput>;
type ItemBorrador = z.infer<typeof itemInput>;

/** Returns a user-facing message for expected item errors, or `null` so unexpected errors are rethrown. */
export function mensajeNoFatal(error: unknown): string | null {
  if (error instanceof DomainError || error instanceof ValidationError) return error.message;
  // decimal.js rejects a malformed quantity with a plain Error.
  if (error instanceof Error && error.message.startsWith("[DecimalError]")) return "El ítem tiene una cantidad que no es un número válido.";
  return null;
}

async function lineasDelItem(tx: Prisma.TransactionClient, tenantId: string, item: ItemBorrador): Promise<LineaACostear[]> {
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
    unidadSimbolo: l.unidadSimbolo,
    unidad: { factorABase: String(l.unidadMedida.factorABase), tipoMagnitud: l.unidadMedida.tipoMagnitud },
    cantidadAPesar: l.cantidadAPesar,
    esEnraseManual: l.esEnraseManual,
    orden: l.orden,
  }));
}

export async function presupuestar(
  tx: Prisma.TransactionClient,
  tenantId: string,
  items: readonly ItemBorrador[],
  opciones: OpcionesPresupuesto = { incluirPrecio: true, incluirCosto: false },
): Promise<Presupuesto> {
  const regla = await cargarReglaPrecioVigente(tx, tenantId);
  if (!regla && !opciones.incluirCosto) return { ok: false, mensaje: MENSAJE_SIN_REGLA_PRECIO };

  const porItem: ({ ok: true; lineas: LineaACostear[] } | { ok: false; mensaje: string })[] = [];
  for (const item of items) {
    try {
      porItem.push({ ok: true, lineas: await lineasDelItem(tx, tenantId, item) });
    } catch (error) {
      const mensaje = mensajeNoFatal(error);
      if (mensaje === null) throw error;
      porItem.push({ ok: false, mensaje });
    }
  }

  const lineasPorItem = porItem.flatMap((p) => (p.ok ? [p.lineas] : []));
  const sinReglaPrecio = regla === null;
  const cotizaciones = regla ? await cotizarItemsAcumulado(tx, tenantId, lineasPorItem, regla) : await costearItemsAcumulado(tx, tenantId, lineasPorItem);

  let siguiente = 0;
  const itemOpciones: OpcionesPresupuesto = {
    incluirPrecio: opciones.incluirPrecio && !sinReglaPrecio,
    incluirCosto: opciones.incluirCosto,
  };
  const resultado: PresupuestoItem[] = porItem.map((p, i) =>
    p.ok ? presupuestoItemDesdeCotizacion(i + 1, cotizaciones[siguiente++]!, itemOpciones) : { indice: i + 1, ok: false, mensaje: p.mensaje },
  );
  return armarPresupuesto(resultado, faltantesDeReceta(cotizaciones), {
    incluirPrecio: itemOpciones.incluirPrecio,
    incluirCosto: itemOpciones.incluirCosto,
    sinReglaPrecio,
  });
}

export const presupuestarRecetaQuery = defineQuery({
  name: "recetas.presupuestar",
  permiso: "cotizaciones.calcular",
  input: presupuestarRecetaInput,
  handler: async ({ tx, session, input }): Promise<Presupuesto> =>
    presupuestar(tx, session.tenantId, input.items, {
      incluirPrecio: true,
      incluirCosto: can(session, "cotizaciones.costo.ver"),
    }),
});

export const presupuestarCostoRecetaQuery = defineQuery({
  name: "recetas.presupuestarCosto",
  permiso: "cotizaciones.costo.ver",
  input: presupuestarRecetaInput,
  handler: async ({ tx, session, input }): Promise<Presupuesto> =>
    presupuestar(tx, session.tenantId, input.items, {
      incluirPrecio: can(session, "cotizaciones.calcular"),
      incluirCosto: true,
    }),
});

export async function presupuestarReceta(input: PresupuestarRecetaWireInput): Promise<Presupuesto> {
  const session = await requireSession();
  // Neither permiso: the first query runs and its pipeline rejects the session.
  const query = !can(session, "cotizaciones.calcular") && can(session, "cotizaciones.costo.ver") ? presupuestarCostoRecetaQuery : presupuestarRecetaQuery;
  return query.execute(input);
}
