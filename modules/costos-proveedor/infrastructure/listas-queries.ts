import { Prisma } from "@/generated/prisma/client";
import { fechaADate, isoDate } from "./fechas-sql";

export interface ListListasPrecioFilter {
  proveedorId?: string;
  fechaDesde?: string;
  fechaHasta?: string;
  page: number;
  pageSize: number;
}

export interface ListaPrecioListItem {
  id: string;
  proveedorId: string;
  proveedorRazonSocial: string;
  formato: string;
  nombreArchivo: string;
  fechaLista: string;
  filasLeidas: number;
  filasAplicadas: number;
  registradoPorNombre: string;
  registradoPorApellido: string;
  registradoEn: Date;
}

export interface ListListasPrecioResult {
  items: ListaPrecioListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export async function listListasPrecio(tx: Prisma.TransactionClient, tenantId: string, filter: ListListasPrecioFilter): Promise<ListListasPrecioResult> {
  const where: Prisma.ListaPrecioProveedorWhereInput = { tenantId };
  if (filter.proveedorId) where.proveedorId = filter.proveedorId;
  if (filter.fechaDesde || filter.fechaHasta) {
    where.fechaLista = {
      ...(filter.fechaDesde ? { gte: fechaADate(filter.fechaDesde) } : {}),
      ...(filter.fechaHasta ? { lte: fechaADate(filter.fechaHasta) } : {}),
    };
  }

  const total = await tx.listaPrecioProveedor.count({ where });
  const rows = await tx.listaPrecioProveedor.findMany({
    where,
    orderBy: [{ registradoEn: "desc" }, { id: "asc" }],
    skip: (filter.page - 1) * filter.pageSize,
    take: filter.pageSize,
    select: {
      id: true,
      proveedorId: true,
      formato: true,
      nombreArchivo: true,
      fechaLista: true,
      filasLeidas: true,
      filasAplicadas: true,
      registradoEn: true,
      proveedor: { select: { razonSocial: true } },
      registradoPor: { select: { nombre: true, apellido: true } },
    },
  });

  return {
    items: rows.map((row) => ({
      id: row.id,
      proveedorId: row.proveedorId,
      proveedorRazonSocial: row.proveedor.razonSocial,
      formato: row.formato,
      nombreArchivo: row.nombreArchivo,
      fechaLista: isoDate(row.fechaLista),
      filasLeidas: row.filasLeidas,
      filasAplicadas: row.filasAplicadas,
      registradoPorNombre: row.registradoPor.nombre,
      registradoPorApellido: row.registradoPor.apellido,
      registradoEn: row.registradoEn,
    })),
    total,
    page: filter.page,
    pageSize: filter.pageSize,
  };
}
