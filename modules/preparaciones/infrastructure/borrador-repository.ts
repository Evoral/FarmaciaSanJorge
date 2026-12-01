import { Prisma } from "@/generated/prisma/client";
import type { TipoInsumo } from "@/generated/prisma/enums";
import { formatNumero } from "@/shared/format/cantidad";
import { textoDesglosePorUnidad, unidadesDelItem } from "../domain/excipiente-por-unidad";

// Type alias (not interface) so it serializes into audit JSON as is.
export type PesadaBorrador = {
  lineaPesajeId: string;
  partidaIds: string[];
  cantidadReal: string | null;
  cantidadManual: string | null;
  motivoAperturaAdicional: string | null;
};

export async function getBorradoresDeFicha(tx: Prisma.TransactionClient, tenantId: string, fichaTecnicaId: string): Promise<Map<string, PesadaBorrador>> {
  const lineas = await tx.lineaPesaje.findMany({ where: { tenantId, fichaTecnicaId }, select: { id: true } });
  const rows = await tx.pesadaBorrador.findMany({ where: { tenantId, lineaPesajeId: { in: lineas.map((l) => l.id) } } });
  return new Map(
    rows.map((r) => [
      r.lineaPesajeId,
      {
        lineaPesajeId: r.lineaPesajeId,
        partidaIds: r.partidaIds,
        cantidadReal: r.cantidadReal?.toString() ?? null,
        cantidadManual: r.cantidadManual?.toString() ?? null,
        motivoAperturaAdicional: r.motivoAperturaAdicional,
      },
    ]),
  );
}

export async function getLineaParaBorrador(tx: Prisma.TransactionClient, tenantId: string, lineaPesajeId: string): Promise<{ drogaId: string; fichaTecnicaId: string } | null> {
  return tx.lineaPesaje.findUnique({ where: { id: lineaPesajeId, tenantId }, select: { drogaId: true, fichaTecnicaId: true } });
}

export async function getDrogaDePartidas(tx: Prisma.TransactionClient, tenantId: string, partidaIds: readonly string[]): Promise<Map<string, string>> {
  const rows = await tx.partida.findMany({ where: { tenantId, id: { in: [...partidaIds] } }, select: { id: true, drogaId: true } });
  return new Map(rows.map((r) => [r.id, r.drogaId]));
}

export async function upsertBorradorPesada(
  tx: Prisma.TransactionClient,
  input: PesadaBorrador & { tenantId: string; actualizadoPorId: string },
): Promise<PesadaBorrador | null> {
  const where = { tenantId_lineaPesajeId: { tenantId: input.tenantId, lineaPesajeId: input.lineaPesajeId } };
  const anterior = await tx.pesadaBorrador.findUnique({ where });
  const data = {
    partidaIds: input.partidaIds,
    cantidadReal: input.cantidadReal,
    cantidadManual: input.cantidadManual,
    motivoAperturaAdicional: input.motivoAperturaAdicional,
    actualizadoPorId: input.actualizadoPorId,
    actualizadoEn: new Date(),
  };
  await tx.pesadaBorrador.upsert({ where, create: { tenantId: input.tenantId, lineaPesajeId: input.lineaPesajeId, ...data }, update: data });
  return anterior
    ? {
        lineaPesajeId: anterior.lineaPesajeId,
        partidaIds: anterior.partidaIds,
        cantidadReal: anterior.cantidadReal?.toString() ?? null,
        cantidadManual: anterior.cantidadManual?.toString() ?? null,
        motivoAperturaAdicional: anterior.motivoAperturaAdicional,
      }
    : null;
}

// Type alias so it serializes into audit JSON as is.
export type ExcipienteBorrador = {
  drogaId: string | null;
  cantidad: string | null;
  porUnidad: boolean;
};

export function textoExcipienteUsado(
  preparacion: {
    excipienteTexto: string | null;
    excipienteDrogaId: string | null;
    excipienteCantidad: Prisma.Decimal | null;
    excipienteCantidadPorUnidad: Prisma.Decimal | null;
  },
  item: { formaFarmaceutica: string; cantidadUnidades: number; fraccionDosisPorUnidad: Prisma.Decimal } | null,
  drogas: Map<string, { nombre: string; simbolo: string }>,
): string | null {
  const droga = preparacion.excipienteDrogaId ? drogas.get(preparacion.excipienteDrogaId) : undefined;
  if (!droga || !preparacion.excipienteCantidad) return preparacion.excipienteTexto;
  const total = `${droga.nombre} ${formatNumero(preparacion.excipienteCantidad.toString())} ${droga.simbolo}`;
  const porUnidad = preparacion.excipienteCantidadPorUnidad;
  const unidades = item
    ? unidadesDelItem({ formaFarmaceutica: item.formaFarmaceutica, cantidadUnidades: item.cantidadUnidades, fraccionDosisPorUnidad: item.fraccionDosisPorUnidad.toString() })
    : null;
  if (!porUnidad || !unidades) return total;
  return `${total} (${textoDesglosePorUnidad(porUnidad.toString(), droga.simbolo, unidades.cantidad, unidades.plural)})`;
}

export async function getExcipienteBorrador(tx: Prisma.TransactionClient, tenantId: string, fichaTecnicaId: string): Promise<ExcipienteBorrador | null> {
  const row = await tx.excipienteBorrador.findUnique({ where: { tenantId_fichaTecnicaId: { tenantId, fichaTecnicaId } } });
  return row ? { drogaId: row.drogaId, cantidad: row.cantidad?.toString() ?? null, porUnidad: row.porUnidad } : null;
}

export async function upsertExcipienteBorrador(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; fichaTecnicaId: string; actualizadoPorId: string } & ExcipienteBorrador,
): Promise<ExcipienteBorrador | null> {
  const anterior = await getExcipienteBorrador(tx, input.tenantId, input.fichaTecnicaId);
  const data = { drogaId: input.drogaId, cantidad: input.cantidad, porUnidad: input.porUnidad, actualizadoPorId: input.actualizadoPorId, actualizadoEn: new Date() };
  await tx.excipienteBorrador.upsert({
    where: { tenantId_fichaTecnicaId: { tenantId: input.tenantId, fichaTecnicaId: input.fichaTecnicaId } },
    create: { tenantId: input.tenantId, fichaTecnicaId: input.fichaTecnicaId, ...data },
    update: data,
  });
  return anterior;
}

// Type alias so it serializes into audit JSON as is.
export type InsumoBorradorFila = {
  tipo: TipoInsumo;
  drogaId: string | null;
  cantidad: string | null;
};

export async function listInsumosBorrador(tx: Prisma.TransactionClient, tenantId: string, fichaTecnicaId: string): Promise<InsumoBorradorFila[]> {
  const rows = await tx.insumoBorrador.findMany({
    where: { tenantId, fichaTecnicaId },
    orderBy: { orden: "asc" },
    select: { tipo: true, drogaId: true, cantidad: true },
  });
  return rows.map((r) => ({ tipo: r.tipo, drogaId: r.drogaId, cantidad: r.cantidad?.toString() ?? null }));
}

export async function reemplazarInsumosBorrador(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; fichaTecnicaId: string; insumos: readonly InsumoBorradorFila[]; actualizadoPorId: string },
): Promise<InsumoBorradorFila[]> {
  const anterior = await listInsumosBorrador(tx, input.tenantId, input.fichaTecnicaId);
  await tx.insumoBorrador.deleteMany({ where: { tenantId: input.tenantId, fichaTecnicaId: input.fichaTecnicaId } });
  if (input.insumos.length > 0) {
    await tx.insumoBorrador.createMany({
      data: input.insumos.map((insumo, orden) => ({
        tenantId: input.tenantId,
        fichaTecnicaId: input.fichaTecnicaId,
        tipo: insumo.tipo,
        orden,
        drogaId: insumo.drogaId,
        cantidad: insumo.cantidad,
        actualizadoPorId: input.actualizadoPorId,
      })),
    });
  }
  return anterior;
}
