import { listSinonimosVigentes } from "@/shared/db/busqueda-droga";
import { Prisma } from "@/generated/prisma/client";
import type { ClaseDroga, TipoInsumo } from "@/generated/prisma/enums";
import type { ItemDosificable } from "../domain/excipiente-por-unidad";
import { reservadoPorOtrasSql } from "./confirmacion-repository";

// Excipiente (openspec/specs/excipiente-preparacion/spec.md)

/** A droga of clase EXCIPIENTE the toma may choose: its unidad base is the unit of the quantity. */
export interface ExcipienteParaToma {
  id: string;
  nombre: string;
  unidadSimbolo: string;
  /** The unidad base, to subtract the drogas' weight from the c.s.p. in the toma (only a MASA one). */
  unidad: { factorABase: string; tipoMagnitud: string };
  /** Vigente synonyms: the buscador finds the excipiente by them too, like every droga buscador (`filtrarOpciones`). */
  sinonimos: string[];
  /**
   * The stock the reserva could draw from (unidad base): the not-vencido lots' balance minus what other INICIADA
   * preparaciones reserved, so the ficha warns of a shortage before "Marcar como preparada" (like a droga's línea).
   */
  disponible: string;
}

/** A droga of clase EXCIPIENTE or MATERIAL the toma may choose as an insumo (openspec/specs/insumos-preparacion/spec.md). */
export interface InsumoParaToma extends ExcipienteParaToma {
  clase: "EXCIPIENTE" | "MATERIAL";
}

/** Per droga, the balance of its lots not vencidos at `jornada`, minus what other INICIADA preparaciones reserved. */
async function disponiblesPorDroga(tx: Prisma.TransactionClient, tenantId: string, drogaIds: readonly string[], jornada: string): Promise<Map<string, string>> {
  if (drogaIds.length === 0) return new Map();
  const rows = await tx.$queryRaw<{ droga_id: string; disponible: string }[]>`
    SELECT p.droga_id, sum(greatest(p.cantidad_disponible - r.reservado, 0))::text AS disponible
    FROM fsj.partida p
    ${reservadoPorOtrasSql(null)}
    WHERE p.tenant_id = ${tenantId}::uuid AND p.droga_id = ANY(${drogaIds as string[]}::uuid[])
      AND (p.fecha_vencimiento_vigente IS NULL OR p.fecha_vencimiento_vigente >= ${jornada}::date)
    GROUP BY p.droga_id
  `;
  return new Map(rows.map((r) => [r.droga_id, r.disponible]));
}

/** The vigente drogas of `clases`, by name, with their vigente synonyms and available stock at `jornada`. */
async function listDrogasParaToma(tx: Prisma.TransactionClient, tenantId: string, clases: ("EXCIPIENTE" | "MATERIAL")[], jornada: string): Promise<InsumoParaToma[]> {
  const rows = await tx.droga.findMany({
    where: { tenantId, clase: { in: clases }, fechaBaja: null },
    orderBy: { nombre: "asc" },
    select: { id: true, nombre: true, clase: true, unidadBase: { select: { simbolo: true, factorABase: true, tipoMagnitud: true } } },
  });
  const sinonimos = await listSinonimosVigentes(
    tx,
    tenantId,
    rows.map((r) => r.id),
  );
  const disponibles = await disponiblesPorDroga(
    tx,
    tenantId,
    rows.map((r) => r.id),
    jornada,
  );
  return rows.map((r) => ({
    id: r.id,
    nombre: r.nombre,
    clase: r.clase === "MATERIAL" ? "MATERIAL" : "EXCIPIENTE",
    unidadSimbolo: r.unidadBase.simbolo,
    unidad: { factorABase: r.unidadBase.factorABase.toString(), tipoMagnitud: r.unidadBase.tipoMagnitud },
    sinonimos: sinonimos.get(r.id) ?? [],
    disponible: disponibles.get(r.id) ?? "0",
  }));
}

export async function listExcipientesParaToma(tx: Prisma.TransactionClient, tenantId: string, jornada: string): Promise<ExcipienteParaToma[]> {
  return (await listDrogasParaToma(tx, tenantId, ["EXCIPIENTE"], jornada)).map(({ id, nombre, unidadSimbolo, unidad, sinonimos, disponible }) => ({
    id,
    nombre,
    unidadSimbolo,
    unidad,
    sinonimos,
    disponible,
  }));
}

export async function listInsumosParaToma(tx: Prisma.TransactionClient, tenantId: string, jornada: string): Promise<InsumoParaToma[]> {
  return listDrogasParaToma(tx, tenantId, ["MATERIAL"], jornada);
}

export async function getDrogaExcipiente(
  tx: Prisma.TransactionClient,
  tenantId: string,
  drogaId: string,
): Promise<{
  id: string;
  nombre: string;
  clase: ClaseDroga;
  esExcipiente: boolean;
  vigente: boolean;
  unidadSimbolo: string;
  unidad: { factorABase: string; tipoMagnitud: string };
} | null> {
  const droga = await tx.droga.findUnique({
    where: { id: drogaId, tenantId },
    select: { id: true, nombre: true, clase: true, fechaBaja: true, unidadBase: { select: { simbolo: true, factorABase: true, tipoMagnitud: true } } },
  });
  return droga
    ? {
        id: droga.id,
        nombre: droga.nombre,
        clase: droga.clase,
        esExcipiente: droga.clase === "EXCIPIENTE",
        vigente: droga.fechaBaja === null,
        unidadSimbolo: droga.unidadBase.simbolo,
        unidad: { factorABase: droga.unidadBase.factorABase.toString(), tipoMagnitud: droga.unidadBase.tipoMagnitud },
      }
    : null;
}

export async function getExcipienteDePreparacion(
  tx: Prisma.TransactionClient,
  tenantId: string,
  preparacionId: string,
): Promise<{ drogaId: string; drogaNombre: string; cantidad: string; cantidadPorUnidad: string | null; unidadSimbolo: string } | null> {
  const preparacion = await tx.preparacion.findUnique({
    where: { id: preparacionId, tenantId },
    select: { excipienteDrogaId: true, excipienteCantidad: true, excipienteCantidadPorUnidad: true },
  });
  if (!preparacion?.excipienteDrogaId || !preparacion.excipienteCantidad) return null;
  const droga = await getDrogaExcipiente(tx, tenantId, preparacion.excipienteDrogaId);
  if (!droga) return null;
  return {
    drogaId: droga.id,
    drogaNombre: droga.nombre,
    cantidad: preparacion.excipienteCantidad.toString(),
    cantidadPorUnidad: preparacion.excipienteCantidadPorUnidad?.toString() ?? null,
    unidadSimbolo: droga.unidadSimbolo,
  };
}

export async function setExcipienteEstructurado(
  tx: Prisma.TransactionClient,
  tenantId: string,
  preparacionId: string,
  excipiente: { drogaId: string; cantidad: string; cantidadPorUnidad: string | null; texto: string },
): Promise<void> {
  await tx.preparacion.update({
    where: { id: preparacionId, tenantId },
    data: {
      excipienteDrogaId: excipiente.drogaId,
      excipienteCantidad: excipiente.cantidad,
      excipienteCantidadPorUnidad: excipiente.cantidadPorUnidad,
      excipienteTexto: excipiente.texto,
    },
  });
}

export async function getFormaDeItemDeFicha(
  tx: Prisma.TransactionClient,
  tenantId: string,
  fichaTecnicaId: string,
): Promise<ItemDosificable | null> {
  const ficha = await tx.fichaTecnica.findUnique({
    where: { id: fichaTecnicaId, tenantId },
    select: { itemReceta: { select: { formaFarmaceutica: true, cantidadUnidades: true, fraccionDosisPorUnidad: true } } },
  });
  if (!ficha) return null;
  const item = ficha.itemReceta;
  return { formaFarmaceutica: item.formaFarmaceutica, cantidadUnidades: item.cantidadUnidades, fraccionDosisPorUnidad: item.fraccionDosisPorUnidad.toString() };
}

export interface InsumoDePreparacion {
  tipo: TipoInsumo;
  drogaId: string;
  drogaNombre: string;
  clase: ClaseDroga;
  cantidad: string;
  unidadSimbolo: string;
  texto: string;
}

/** Must be called while INICIADA (INV-P08 DB trigger refuses otherwise). */
export async function insertInsumosPreparacion(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; preparacionId: string; insumos: readonly { tipo: TipoInsumo; drogaId: string; cantidad: string; texto: string }[] },
): Promise<void> {
  if (input.insumos.length === 0) return;
  await tx.insumoPreparacion.createMany({
    data: input.insumos.map((insumo, orden) => ({ tenantId: input.tenantId, preparacionId: input.preparacionId, orden, ...insumo })),
  });
}

export async function listInsumosDePreparacion(tx: Prisma.TransactionClient, tenantId: string, preparacionId: string): Promise<InsumoDePreparacion[]> {
  const rows = await tx.insumoPreparacion.findMany({
    where: { tenantId, preparacionId },
    orderBy: { orden: "asc" },
    select: { tipo: true, drogaId: true, cantidad: true, texto: true },
  });
  if (rows.length === 0) return [];
  const drogas = await tx.droga.findMany({
    where: { tenantId, id: { in: rows.map((r) => r.drogaId) } },
    select: { id: true, nombre: true, clase: true, unidadBase: { select: { simbolo: true } } },
  });
  return rows.flatMap((r) => {
    const droga = drogas.find((d) => d.id === r.drogaId);
    return droga
      ? [{ tipo: r.tipo, drogaId: r.drogaId, drogaNombre: droga.nombre, clase: droga.clase, cantidad: r.cantidad.toString(), unidadSimbolo: droga.unidadBase.simbolo, texto: r.texto }]
      : [];
  });
}
