import type { Prisma } from "@/generated/prisma/client";
import type { TipoMagnitud, UnidadMedidaRef } from "../domain/calcular-ficha-tecnica";
import { unidadRef } from "./unidad-ref";

/** Resolves the single base unit (`es_base`) per `TipoMagnitud`; missing magnitudes are omitted. */
export type UnidadBase = UnidadMedidaRef & { simbolo: string };

export async function getUnidadesBase(tx: Prisma.TransactionClient): Promise<Partial<Record<TipoMagnitud, UnidadBase>>> {
  const rows = await tx.unidadMedida.findMany({
    where: { esBase: true },
    select: { id: true, tipoMagnitud: true, factorABase: true, simbolo: true },
  });
  const result: Partial<Record<TipoMagnitud, UnidadBase>> = {};
  for (const r of rows) {
    result[r.tipoMagnitud as TipoMagnitud] = { id: r.id, tipoMagnitud: r.tipoMagnitud as TipoMagnitud, factorABase: r.factorABase.toString(), simbolo: r.simbolo };
  }
  return result;
}

export interface UnidadParaBorrador {
  ref: UnidadMedidaRef;
  vigente: boolean;
}

export async function getUnidadesParaBorrador(tx: Prisma.TransactionClient, ids: readonly string[]): Promise<Map<string, UnidadParaBorrador>> {
  if (ids.length === 0) return new Map();
  const rows = await tx.unidadMedida.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: { id: true, tipoMagnitud: true, factorABase: true, simbolo: true, fechaBaja: true },
  });
  return new Map(rows.map((r) => [r.id, { ref: unidadRef(r), vigente: r.fechaBaja === null }]));
}

export async function getDrogasParaBorrador(
  tx: Prisma.TransactionClient,
  tenantId: string,
  ids: readonly string[],
): Promise<Map<string, { nombre: string; vigente: boolean }>> {
  if (ids.length === 0) return new Map();
  const rows = await tx.droga.findMany({ where: { tenantId, id: { in: [...new Set(ids)] } }, select: { id: true, nombre: true, fechaBaja: true } });
  return new Map(rows.map((r) => [r.id, { nombre: r.nombre, vigente: r.fechaBaja === null }]));
}

export async function getSinonimosParaBorrador(tx: Prisma.TransactionClient, tenantId: string, ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await tx.drogaAlias.findMany({ where: { tenantId, id: { in: [...new Set(ids)] } }, select: { id: true, texto: true } });
  return new Map(rows.map((r) => [r.id, r.texto]));
}

/**
 * Reads `exceso_pesada_porcentaje` (`openspec/specs/ficha-tecnica/spec.md`), defaulting to "0" if unconfigured.
 * `precision_balanza` is not read here because the ficha does not round (R8).
 */
export async function getParametrosPesaje(tx: Prisma.TransactionClient, tenantId: string): Promise<{ excesoPesadaPorcentaje: string }> {
  const row = await tx.parametro.findFirst({
    where: { tenantId, clave: "exceso_pesada_porcentaje" },
    select: { valor: true },
  });
  return { excesoPesadaPorcentaje: row?.valor ?? "0" };
}
