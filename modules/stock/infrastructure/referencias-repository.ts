import { Prisma } from "@/generated/prisma/client";
import { DIAS_ALERTA_VENCIMIENTO_PARTIDA_DEFAULT } from "../domain/partida";

export async function jornadaActualTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const rows = await tx.$queryRaw<{ jornada: string }[]>`
    SELECT fsj.jornada_actual(${tenantId}::uuid)::text AS jornada
  `;
  if (!rows[0]) throw new Error(`jornadaActualTenant: no row for tenant ${tenantId}`);
  return rows[0].jornada;
}

export async function getZonaHorariaTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { zonaHoraria: true } });
  return tenant.zonaHoraria;
}

/** `tenant.fecha_activacion_contralor` -- INV-L16 pre-check (mirrors `movimiento_stock_validar_vale` trigger). */
export async function getFechaActivacionContralor(tx: Prisma.TransactionClient, tenantId: string): Promise<Date | null> {
  const row = await tx.tenant.findUnique({ where: { id: tenantId }, select: { fechaActivacionContralor: true } });
  return row?.fechaActivacionContralor ?? null;
}

/** Reads `fsj.parametro` directly due to module boundaries, falling back to `DIAS_ALERTA_VENCIMIENTO_PARTIDA_DEFAULT` if absent. */
export async function getDiasAlertaVencimiento(tx: Prisma.TransactionClient, tenantId: string): Promise<number> {
  const row = await tx.parametro.findUnique({
    where: { tenantId_clave: { tenantId, clave: "dias_alerta_vencimiento_partida" } },
    select: { valor: true },
  });
  const raw = row?.valor ?? DIAS_ALERTA_VENCIMIENTO_PARTIDA_DEFAULT;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 30;
}

export interface DrogaParaIngreso {
  id: string;
  nombre: string;
  unidadBaseId: string;
  tipoControl: string;
  /** Only `DROGA` requires `fecha_vencimiento`. */
  clase: "DROGA" | "EXCIPIENTE" | "MATERIAL";
  seDosificaEnUi: boolean;
  admiteConcentracion: boolean;
  fechaBaja: Date | null;
}

export async function getDrogaParaIngreso(tx: Prisma.TransactionClient, tenantId: string, drogaId: string): Promise<DrogaParaIngreso | null> {
  const row = await tx.droga.findUnique({
    where: { id: drogaId, tenantId },
    select: { id: true, nombre: true, unidadBaseId: true, tipoControl: true, clase: true, seDosificaEnUi: true, admiteConcentracion: true, fechaBaja: true },
  });
  return row;
}

/** Checked before `fsj.convertir` for clear Spanish messages instead of INV-M01. */
export interface UnidadParaConversion {
  id: string;
  codigo: string;
  simbolo: string;
  tipoMagnitud: string;
  fechaBaja: Date | null;
}

/** Global catalog (no tenant filter; bajas included). Missing ids are absent from the map. */
export async function getUnidadesParaConversion(tx: Prisma.TransactionClient, unidadIds: readonly string[]): Promise<Map<string, UnidadParaConversion>> {
  const rows = await tx.unidadMedida.findMany({
    where: { id: { in: [...new Set(unidadIds)] } },
    select: { id: true, codigo: true, simbolo: true, tipoMagnitud: true, fechaBaja: true },
  });
  return new Map(rows.map((row) => [row.id, row]));
}

/** `fsj.convertir(valor, origen, destino)` -- INV-M01. Never converts across `tipo_magnitud` (raises INV-M01, mapped by `mapDbError`). */
export async function convertirUnidad(tx: Prisma.TransactionClient, valor: string, unidadOrigenId: string, unidadDestinoId: string): Promise<string> {
  if (unidadOrigenId === unidadDestinoId) return valor;
  const rows = await tx.$queryRaw<{ resultado: string }[]>`
    SELECT fsj.convertir(${valor}::numeric, ${unidadOrigenId}::uuid, ${unidadDestinoId}::uuid)::text AS resultado
  `;
  if (!rows[0]) throw new Error("convertirUnidad: fsj.convertir returned no row");
  return rows[0].resultado;
}
