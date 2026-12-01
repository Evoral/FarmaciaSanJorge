import { Prisma } from "@/generated/prisma/client";
import { MODO_LECTOR_QR_POR_DEFECTO, parseModoLectorQr, type ModoLectorQr } from "../domain/modo-lector-qr";
import { busquedaDrogaLike, patron } from "@/shared/db/busqueda-droga";

export interface DrogaOpcion {
  id: string;
  nombre: string;
  unidadBaseId: string;
  unidadBaseSimbolo: string;
  seDosificaEnUi: boolean;
  sinonimo: string | null;
  sinonimoId: string | null;
}

/** Returns both droga names and vigente synonyms as separate options (openspec/specs/sinonimos-droga/spec.md R9); excludes MATERIAL. */
export async function listDrogasParaReceta(
  tx: Prisma.TransactionClient,
  tenantId: string,
  search?: string,
  limit = 20,
): Promise<DrogaOpcion[]> {
  const like = busquedaDrogaLike(search);
  const texto = (search ?? "").trim().slice(0, 100);
  const rows = await tx.$queryRaw<{ id: string; nombre: string; unidad_base_id: string; simbolo: string; se_dosifica_en_ui: boolean; sinonimo: string | null; sinonimo_id: string | null }[]>`
    SELECT id, nombre, unidad_base_id, simbolo, se_dosifica_en_ui, sinonimo, sinonimo_id FROM (
      SELECT d.id, d.nombre::text AS nombre, d.unidad_base_id, u.simbolo, d.se_dosifica_en_ui, NULL::text AS sinonimo, NULL::text AS sinonimo_id,
        fsj.normalizar_nombre(d.nombre) = fsj.normalizar_nombre(${texto}::text) AS exacto
      FROM fsj.droga d
      JOIN fsj.unidad_medida u ON u.id = d.unidad_base_id
      WHERE d.tenant_id = ${tenantId}::uuid
        AND d.fecha_baja IS NULL
        AND d.clase <> 'MATERIAL'
        AND ${like === null ? Prisma.sql`TRUE` : Prisma.sql`fsj.normalizar_nombre(d.nombre) LIKE ${patron(like)}`}
      UNION ALL
      SELECT d.id, d.nombre::text, d.unidad_base_id, u.simbolo, d.se_dosifica_en_ui, da.texto::text, da.id::text,
        fsj.normalizar_nombre(da.alias_normalizado) = fsj.normalizar_nombre(${texto}::text)
      FROM fsj.droga_alias da
      JOIN fsj.droga d ON d.id = da.droga_id AND d.tenant_id = da.tenant_id
      JOIN fsj.unidad_medida u ON u.id = d.unidad_base_id
      WHERE da.tenant_id = ${tenantId}::uuid
        AND da.fecha_baja IS NULL
        AND d.fecha_baja IS NULL
        AND d.clase <> 'MATERIAL'
        AND ${like === null ? Prisma.sql`FALSE` : Prisma.sql`fsj.normalizar_nombre(da.alias_normalizado) LIKE ${patron(like)}`}
    ) t
    ORDER BY t.exacto DESC, (t.sinonimo IS NOT NULL), t.nombre, t.sinonimo, t.id
    LIMIT ${limit}::int
  `;
  return rows.map((r) => ({ id: r.id, nombre: r.nombre, unidadBaseId: r.unidad_base_id, unidadBaseSimbolo: r.simbolo, seDosificaEnUi: r.se_dosifica_en_ui, sinonimo: r.sinonimo, sinonimoId: r.sinonimo_id }));
}

export interface SinonimoDeComponente {
  id: string;
  drogaId: string;
  texto: string;
  vigente: boolean;
}

export async function getSinonimosParaComponentes(tx: Prisma.TransactionClient, tenantId: string, ids: string[]): Promise<Map<string, SinonimoDeComponente>> {
  if (ids.length === 0) return new Map();
  const rows = await tx.drogaAlias.findMany({
    where: { tenantId, id: { in: [...new Set(ids)] } },
    select: { id: true, drogaId: true, texto: true, fechaBaja: true, droga: { select: { fechaBaja: true } } },
  });
  return new Map(rows.map((r) => [r.id, { id: r.id, drogaId: r.drogaId, texto: r.texto, vigente: r.fechaBaja === null && r.droga.fechaBaja === null }]));
}

/** Returns "drogaId|drogaAliasId" pairs already saved so an edit can keep a deactivated synonym. */
export async function listSinonimosGuardadosDeReceta(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<Set<string>> {
  const rows = await tx.componenteItemReceta.findMany({
    where: { tenantId, itemReceta: { recetaId }, drogaAliasId: { not: null } },
    select: { drogaId: true, drogaAliasId: true },
  });
  return new Set(rows.map((r) => `${r.drogaId}|${r.drogaAliasId}`));
}

export interface UnidadOpcion {
  id: string;
  nombre: string;
  simbolo: string;
  tipoMagnitud: string;
}

/** Catalog units never prescribed in a receta; hidden from the picker only (still valid elsewhere, e.g. the cost comparator). */
const UNIDADES_OCULTAS_EN_RECETA = ["MICROLITRO"];

export async function listUnidadesParaReceta(tx: Prisma.TransactionClient): Promise<UnidadOpcion[]> {
  const rows = await tx.unidadMedida.findMany({
    where: { fechaBaja: null, codigo: { notIn: UNIDADES_OCULTAS_EN_RECETA } },
    orderBy: [{ tipoMagnitud: "asc" }, { factorABase: "asc" }, { nombre: "asc" }],
    select: { id: true, nombre: true, simbolo: true, tipoMagnitud: true },
  });
  return rows;
}

/** Reads `lector_qr_receta` directly (module boundary); falls back to CAMARA on missing/unknown value (openspec/specs/importacion-receta-qr/spec.md). */
export async function getModoLectorQrFarmacia(tx: Prisma.TransactionClient, tenantId: string): Promise<ModoLectorQr> {
  const row = await tx.parametro.findUnique({
    where: { tenantId_clave: { tenantId, clave: "lector_qr_receta" } },
    select: { valor: true },
  });
  return parseModoLectorQr(row?.valor) ?? MODO_LECTOR_QR_POR_DEFECTO;
}
