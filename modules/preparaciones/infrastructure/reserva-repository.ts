import { Prisma } from "@/generated/prisma/client";

export interface ReservaDePreparacion {
  lineaPesajeId: string;
  partidaId: string;
  /** Physical, in the droga's unidad base; `"0"` = chosen but not needed by the split. */
  cantidad: string;
  cantidadManual: string | null;
  equivalenciaManual?: boolean;
  motivoAperturaAdicional: string | null;
  cantidadReal: string | null;
  pesadaAutorizadaPorId: string | null;
}

export async function insertReservas(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; preparacionId: string; reservadaPorId: string; reservas: readonly ReservaDePreparacion[] },
): Promise<void> {
  await tx.reservaStock.createMany({
    data: input.reservas.map((r) => ({
      tenantId: input.tenantId,
      preparacionId: input.preparacionId,
      lineaPesajeId: r.lineaPesajeId,
      partidaId: r.partidaId,
      cantidad: r.cantidad,
      cantidadManual: r.cantidadManual,
      equivalenciaManual: r.equivalenciaManual ?? false,
      motivoAperturaAdicional: r.motivoAperturaAdicional,
      cantidadReal: r.cantidadReal,
      pesadaAutorizadaPorId: r.pesadaAutorizadaPorId,
      reservadaPorId: input.reservadaPorId,
    })),
  });
}

/** Line-based reservas for a preparación (line-less excipiente/insumo reservas are in `listReservasSinLinea`). */
export async function listReservasDePreparacion(tx: Prisma.TransactionClient, tenantId: string, preparacionId: string): Promise<ReservaDePreparacion[]> {
  const rows = await tx.reservaStock.findMany({
    where: { tenantId, preparacionId, lineaPesajeId: { not: null } },
    orderBy: [{ lineaPesajeId: "asc" }, { partidaId: "asc" }],
    select: { lineaPesajeId: true, partidaId: true, cantidad: true, cantidadManual: true, equivalenciaManual: true, motivoAperturaAdicional: true, cantidadReal: true, pesadaAutorizadaPorId: true },
  });
  return rows.map((r) => ({
    lineaPesajeId: r.lineaPesajeId!,
    partidaId: r.partidaId,
    cantidad: r.cantidad.toString(),
    cantidadManual: r.cantidadManual ? r.cantidadManual.toString() : null,
    equivalenciaManual: r.equivalenciaManual,
    motivoAperturaAdicional: r.motivoAperturaAdicional,
    cantidadReal: r.cantidadReal ? r.cantidadReal.toString() : null,
    pesadaAutorizadaPorId: r.pesadaAutorizadaPorId,
  }));
}

export async function listDrogasEquivalenciaManualDePreparacion(
  tx: Prisma.TransactionClient,
  tenantId: string,
  preparacionId: string,
  estado: string,
): Promise<string[]> {
  if (estado === "INICIADA") {
    const rows = await tx.$queryRaw<{ droga_nombre: string }[]>`
      SELECT DISTINCT coalesce(l.droga_nombre, d.nombre::text) AS droga_nombre
      FROM fsj.reserva_stock rs
      LEFT JOIN fsj.linea_pesaje l ON l.tenant_id = rs.tenant_id AND l.id = rs.linea_pesaje_id
      JOIN fsj.partida p ON p.tenant_id = rs.tenant_id AND p.id = rs.partida_id
      JOIN fsj.droga d ON d.tenant_id = p.tenant_id AND d.id = p.droga_id
      WHERE rs.tenant_id = ${tenantId}::uuid AND rs.preparacion_id = ${preparacionId}::uuid AND rs.equivalencia_manual = true
      ORDER BY droga_nombre ASC
    `;
    return rows.map((r) => r.droga_nombre);
  }
  const rows = await tx.$queryRaw<{ droga_nombre: string }[]>`
    SELECT DISTINCT coalesce(l.droga_nombre, d.nombre::text) AS droga_nombre
    FROM fsj.movimiento_stock m
    LEFT JOIN fsj.linea_pesaje l ON l.tenant_id = m.tenant_id AND l.id = m.linea_pesaje_id
    JOIN fsj.partida p ON p.tenant_id = m.tenant_id AND p.id = m.partida_id
    JOIN fsj.droga d ON d.tenant_id = p.tenant_id AND d.id = p.droga_id
    WHERE m.tenant_id = ${tenantId}::uuid AND m.preparacion_id = ${preparacionId}::uuid
      AND m.tipo = 'EGRESO_PREPARACION' AND m.equivalencia_manual = true
    ORDER BY droga_nombre ASC
  `;
  return rows.map((r) => r.droga_nombre);
}

export async function deleteReservasDePreparacion(tx: Prisma.TransactionClient, tenantId: string, preparacionId: string): Promise<number> {
  const { count } = await tx.reservaStock.deleteMany({ where: { tenantId, preparacionId } });
  return count;
}

export async function listReservasSinLinea(
  tx: Prisma.TransactionClient,
  tenantId: string,
  preparacionId: string,
  drogaId?: string,
): Promise<{ partidaId: string; drogaId: string; cantidad: string }[]> {
  const rows = await tx.$queryRaw<{ partida_id: string; droga_id: string; cantidad: string }[]>`
    SELECT rs.partida_id, p.droga_id, rs.cantidad::text AS cantidad
    FROM fsj.reserva_stock rs
    JOIN fsj.partida p ON p.tenant_id = rs.tenant_id AND p.id = rs.partida_id
    WHERE rs.tenant_id = ${tenantId}::uuid AND rs.preparacion_id = ${preparacionId}::uuid AND rs.linea_pesaje_id IS NULL
    ORDER BY rs.partida_id ASC
  `;
  return rows
    .map((r) => ({ partidaId: r.partida_id, drogaId: r.droga_id, cantidad: r.cantidad }))
    .filter((r) => drogaId === undefined || r.drogaId === drogaId);
}

export async function insertReservasSinLinea(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; preparacionId: string; reservadaPorId: string; partes: readonly { partidaId: string; cantidad: string }[] },
): Promise<void> {
  if (input.partes.length === 0) return;
  await tx.reservaStock.createMany({
    data: input.partes.map((p) => ({
      tenantId: input.tenantId,
      preparacionId: input.preparacionId,
      lineaPesajeId: null,
      partidaId: p.partidaId,
      cantidad: p.cantidad,
      reservadaPorId: input.reservadaPorId,
    })),
  });
}

export async function deleteReservasSinLinea(tx: Prisma.TransactionClient, tenantId: string, preparacionId: string, drogaId: string): Promise<void> {
  const partidaIds = (await listReservasSinLinea(tx, tenantId, preparacionId, drogaId)).map((r) => r.partidaId);
  if (partidaIds.length === 0) return;
  await tx.reservaStock.deleteMany({ where: { tenantId, preparacionId, lineaPesajeId: null, partidaId: { in: partidaIds } } });
}
