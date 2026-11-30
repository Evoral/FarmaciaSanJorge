/**
 * Shared droga search rule (openspec/specs/sinonimos-droga/spec.md): matches
 * normalized name or vigente synonym (`fsj.droga_alias`). Kept in `shared/`
 * because multiple modules' pickers cannot import each other's infrastructure.
 * Runs inside the caller's open tenant transaction; `tenantId` is defense-in-depth.
 */
import { Prisma } from "@/generated/prisma/client";

/** Escapes LIKE wildcards (`\` default escape) and caps length; `null` = no search. */
export function busquedaDrogaLike(busqueda: string | null | undefined): string | null {
  const texto = (busqueda ?? "").trim().slice(0, 100);
  if (texto.length === 0) return null;
  return texto.replace(/[\\%_]/g, "\\$&");
}

export function patron(busqueda: string): Prisma.Sql {
  return Prisma.sql`('%' || fsj.normalizar_nombre(${busqueda}::text) || '%')`;
}

/** SQL condition matching droga name or vigente synonym; `alias` must be a code constant, never user input. */
export function drogaCoincideSql(alias: string, busqueda: string | null | undefined): Prisma.Sql {
  const like = busquedaDrogaLike(busqueda);
  if (like === null) return Prisma.sql`TRUE`;
  const d = Prisma.raw(alias);
  return Prisma.sql`(
    fsj.normalizar_nombre(${d}.nombre) LIKE ${patron(like)}
    OR EXISTS (
      SELECT 1 FROM fsj.droga_alias da
      WHERE da.tenant_id = ${d}.tenant_id
        AND da.droga_id = ${d}.id
        AND da.fecha_baja IS NULL
        AND fsj.normalizar_nombre(da.alias_normalizado) LIKE ${patron(like)}
    )
  )`;
}

/** Matched vigente synonym (`texto` or `id`), or NULL when the canonical name matches. */
export function sinonimoCoincidenteSql(alias: string, busqueda: string | null | undefined, columna: "texto" | "id" = "texto"): Prisma.Sql {
  const like = busquedaDrogaLike(busqueda);
  if (like === null) return Prisma.sql`NULL::text`;
  const d = Prisma.raw(alias);
  const valor = columna === "id" ? Prisma.sql`da.id::text` : Prisma.sql`da.texto`;
  return Prisma.sql`(
    CASE WHEN fsj.normalizar_nombre(${d}.nombre) LIKE ${patron(like)} THEN NULL::text
    ELSE (
      SELECT ${valor} FROM fsj.droga_alias da
      WHERE da.tenant_id = ${d}.tenant_id
        AND da.droga_id = ${d}.id
        AND da.fecha_baja IS NULL
        AND fsj.normalizar_nombre(da.alias_normalizado) LIKE ${patron(like)}
      ORDER BY da.texto
      LIMIT 1
    ) END
  )`;
}

/** Matching droga ids -> matched synonym (`null` if name matched), for Prisma queries that cannot embed SQL fragments. */
export async function buscarDrogasPorTexto(tx: Prisma.TransactionClient, tenantId: string, busqueda: string): Promise<Map<string, string | null>> {
  const rows = await tx.$queryRaw<{ id: string; sinonimo: string | null }[]>`
    SELECT d.id, ${sinonimoCoincidenteSql("d", busqueda)} AS sinonimo
    FROM fsj.droga d
    WHERE d.tenant_id = ${tenantId}::uuid
      AND ${drogaCoincideSql("d", busqueda)}
  `;
  return new Map(rows.map((row) => [row.id, row.sinonimo]));
}

/** Vigente synonyms per droga; `drogaIds` omitted loads all for the tenant. */
export async function listSinonimosVigentes(tx: Prisma.TransactionClient, tenantId: string, drogaIds?: readonly string[]): Promise<Map<string, string[]>> {
  if (drogaIds && drogaIds.length === 0) return new Map();
  const rows = await tx.drogaAlias.findMany({
    where: { tenantId, fechaBaja: null, ...(drogaIds ? { drogaId: { in: [...new Set(drogaIds)] } } : {}) },
    orderBy: [{ texto: "asc" }],
    select: { drogaId: true, texto: true },
  });
  const porDroga = new Map<string, string[]>();
  for (const row of rows) {
    const lista = porDroga.get(row.drogaId);
    if (lista) lista.push(row.texto);
    else porDroga.set(row.drogaId, [row.texto]);
  }
  return porDroga;
}
