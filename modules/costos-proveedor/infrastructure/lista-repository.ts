import { Prisma } from "@/generated/prisma/client";
import type { AliasDroga } from "@/modules/recetas/domain/importacion-receta";
import type { DrogaParaLista, UnidadParaLista, VigenteParaLista } from "../domain/importacion-lista";
import { fechaADate, isoDate } from "./fechas-sql";

export interface NuevaListaPrecioProveedorInput {
  tenantId: string;
  proveedorId: string;
  formato: "XLS" | "XLSX" | "PDF";
  nombreArchivo: string;
  hashSha256: string;
  fechaLista: string;
  filasLeidas: number;
  filasAplicadas: number;
  registradoPorId: string;
}

export async function insertListaPrecioProveedor(tx: Prisma.TransactionClient, input: NuevaListaPrecioProveedorInput): Promise<{ id: string }> {
  return tx.listaPrecioProveedor.create({
    data: { ...input, fechaLista: fechaADate(input.fechaLista) },
    select: { id: true },
  });
}

export async function existeListaConHash(tx: Prisma.TransactionClient, tenantId: string, proveedorId: string, hashSha256: string): Promise<boolean> {
  const row = await tx.listaPrecioProveedor.findFirst({ where: { tenantId, proveedorId, hashSha256 }, select: { id: true } });
  return row !== null;
}

export async function buscarListaPorHash(
  tx: Prisma.TransactionClient,
  tenantId: string,
  proveedorId: string,
  hashSha256: string,
): Promise<{ id: string; registradoEn: Date } | null> {
  return tx.listaPrecioProveedor.findFirst({ where: { tenantId, proveedorId, hashSha256 }, select: { id: true, registradoEn: true } });
}

export async function listDrogasVigentesParaLista(tx: Prisma.TransactionClient, tenantId: string): Promise<DrogaParaLista[]> {
  const rows = await tx.droga.findMany({
    where: { tenantId, fechaBaja: null },
    orderBy: [{ nombre: "asc" }],
    select: { id: true, nombre: true, unidadBaseId: true, unidadBase: { select: { tipoMagnitud: true } } },
  });
  return rows.map((row) => ({ id: row.id, nombre: row.nombre, unidadBaseId: row.unidadBaseId, tipoMagnitud: row.unidadBase.tipoMagnitud }));
}

export async function listAliasesVigentesParaLista(tx: Prisma.TransactionClient, tenantId: string, aliasesNormalizados: readonly string[]): Promise<AliasDroga[]> {
  if (aliasesNormalizados.length === 0) return [];
  return tx.drogaAlias.findMany({
    where: { tenantId, aliasNormalizado: { in: [...new Set(aliasesNormalizados)] }, fechaBaja: null, droga: { fechaBaja: null } },
    select: { aliasNormalizado: true, drogaId: true },
  });
}

/** Checks vigente synonyms and vigente drug names (INV-DRG-002: a synonym can never repeat a drug's name); returns `esNombre: true` for the latter. */
export async function getDrogaAlias(
  tx: Prisma.TransactionClient,
  tenantId: string,
  aliasNormalizado: string,
): Promise<{ id: string; drogaId: string; esNombre?: boolean } | null> {
  const rows = await tx.$queryRaw<{ id: string; droga_id: string; es_nombre: boolean }[]>`
    SELECT id, droga_id, es_nombre FROM (
      SELECT 1 AS orden, a.id, a.droga_id, false AS es_nombre
      FROM fsj.droga_alias a
      JOIN fsj.droga d ON d.tenant_id = a.tenant_id AND d.id = a.droga_id
      WHERE a.tenant_id = ${tenantId}::uuid AND a.alias_normalizado = ${aliasNormalizado}::text AND a.fecha_baja IS NULL AND d.fecha_baja IS NULL
      UNION ALL
      SELECT 2, d.id, d.id, true
      FROM fsj.droga d
      WHERE d.tenant_id = ${tenantId}::uuid AND d.fecha_baja IS NULL AND fsj.normalizar_nombre(d.nombre) = fsj.normalizar_nombre(${aliasNormalizado}::text)
    ) t
    ORDER BY orden
    LIMIT 1
  `;
  const row = rows[0];
  return row ? { id: row.id, drogaId: row.droga_id, esNombre: row.es_nombre } : null;
}

export async function insertDrogaAlias(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; drogaId: string; aliasNormalizado: string; texto: string; creadoPorId: string },
): Promise<{ id: string }> {
  return tx.drogaAlias.create({ data: input, select: { id: true } });
}

export async function listUnidadesParaLista(tx: Prisma.TransactionClient): Promise<UnidadParaLista[]> {
  const rows = await tx.unidadMedida.findMany({
    orderBy: [{ tipoMagnitud: "asc" }, { factorABase: "desc" }, { codigo: "asc" }],
    select: { id: true, codigo: true, simbolo: true, tipoMagnitud: true, factorABase: true, fechaBaja: true },
  });
  return rows.map((row) => ({
    id: row.id,
    codigo: row.codigo,
    simbolo: row.simbolo,
    tipoMagnitud: row.tipoMagnitud,
    factorABase: row.factorABase.toFixed(),
    vigente: row.fechaBaja === null,
  }));
}

export async function getCostosVigentesDeProveedor(tx: Prisma.TransactionClient, tenantId: string, proveedorId: string): Promise<VigenteParaLista[]> {
  const rows = await tx.costoProveedor.findMany({
    where: { tenantId, proveedorId, vigenteHasta: null },
    orderBy: [{ drogaId: "asc" }],
    select: {
      id: true,
      drogaId: true,
      precioInformado: true,
      unidadPrecioId: true,
      costoUnitario: true,
      fechaPrecio: true,
      alicuotaIva: true,
      unidadPrecio: { select: { simbolo: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    drogaId: row.drogaId,
    precioInformado: row.precioInformado.toFixed(),
    unidadPrecioId: row.unidadPrecioId,
    unidadPrecioSimbolo: row.unidadPrecio.simbolo,
    costoUnitario: row.costoUnitario.toFixed(),
    fechaPrecio: isoDate(row.fechaPrecio),
    alicuotaIva: row.alicuotaIva.toFixed(),
  }));
}
