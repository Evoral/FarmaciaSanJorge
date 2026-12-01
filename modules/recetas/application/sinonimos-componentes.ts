/**
 * Validates display-only component synonyms (`drogaAliasId`, openspec/specs/sinonimos-droga/spec.md).
 * Must belong to the component's droga (DB composite FK backstop) and be vigente, unless already
 * saved on the edited receta (`guardados`) so deactivated synonyms never break untouched items.
 */
import type { Prisma } from "@/generated/prisma/client";
import { ValidationError } from "@/shared/errors";
import { getSinonimosParaComponentes } from "../infrastructure/formulario-queries";

export const MENSAJE_SINONIMO_DE_OTRA_DROGA = "El nombre con que se eligió una droga no corresponde a esa droga. Volvé a elegirla.";

export function mensajeSinonimoDadoDeBaja(texto: string): string {
  return `«${texto}» ya no es un nombre vigente de esa droga. Volvé a elegir la droga.`;
}

export async function validarSinonimosDeComponentes(
  tx: Prisma.TransactionClient,
  tenantId: string,
  componentes: readonly { drogaId: string; drogaAliasId?: string | null }[],
  guardados?: () => Promise<ReadonlySet<string>>,
): Promise<Map<string, string>> {
  const ids = componentes.flatMap((c) => (c.drogaAliasId ? [c.drogaAliasId] : []));
  if (ids.length === 0) return new Map();
  const sinonimos = await getSinonimosParaComponentes(tx, tenantId, ids);
  let yaGuardados: ReadonlySet<string> | null = null;
  for (const c of componentes) {
    if (!c.drogaAliasId) continue;
    const sinonimo = sinonimos.get(c.drogaAliasId);
    if (!sinonimo || sinonimo.drogaId !== c.drogaId) throw new ValidationError(MENSAJE_SINONIMO_DE_OTRA_DROGA);
    if (sinonimo.vigente) continue;
    yaGuardados ??= guardados ? await guardados() : new Set<string>();
    if (!yaGuardados.has(`${c.drogaId}|${c.drogaAliasId}`)) throw new ValidationError(mensajeSinonimoDadoDeBaja(sinonimo.texto));
  }
  return new Map([...sinonimos.values()].map((s) => [s.id, s.texto]));
}
