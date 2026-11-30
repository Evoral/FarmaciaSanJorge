/**
 * Shared persona search rule: matches when every query word is a substring
 * of nombre/apellido in any order, ignoring accents, case, and punctuation.
 * Kept in `shared/` because multiple modules search personas without
 * cross-importing infrastructure. `tenantId` is defense-in-depth inside RLS.
 */
import { Prisma } from "@/generated/prisma/client";

/** Allowed table names; constants from code, never user input. */
export type TablaPersona = "paciente" | "medico";

export function palabrasBusquedaPersona(busqueda: string | null | undefined): string[] {
  const texto = (busqueda ?? "").trim().slice(0, 100);
  if (texto.length === 0) return [];
  return texto.split(/\s+/).map((palabra) => palabra.replace(/[\\%_]/g, "\\$&"));
}

/** Matching persona ids (all states) for Prisma `id: { in: ids }` filters. */
export async function buscarPersonasPorNombre(tx: Prisma.TransactionClient, tabla: TablaPersona, tenantId: string, busqueda: string): Promise<string[]> {
  // Split on punctuation so only letters/digits remain and punctuation-only queries match nothing.
  const terminos = palabrasBusquedaPersona(busqueda).flatMap((palabra) => palabra.split(/[^\p{L}\p{N}]+/u).filter(Boolean));
  if (terminos.length === 0) return [];
  // Concatenated apellido+nombre+apellido matches terms spanning both in either order ("delafuente", "perezjuan").
  const persona = Prisma.sql`regexp_replace(fsj.normalizar_nombre(coalesce(p.apellido, '') || coalesce(p.nombre, '') || coalesce(p.apellido, '')), '[^[:alnum:]]', '', 'g')`;
  const condiciones = terminos.map((termino) => Prisma.sql`${persona} LIKE ('%' || fsj.normalizar_nombre(${termino}::text) || '%')`);
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT p.id FROM fsj.${Prisma.raw(tabla)} p
    WHERE p.tenant_id = ${tenantId}::uuid
      AND ${Prisma.join(condiciones, " AND ")}
  `;
  return rows.map((row) => row.id);
}
