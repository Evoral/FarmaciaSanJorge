/**
 * Pure permiso-gating for home dashboard cards; kept in `shared/` so unit
 * tests and `app/(app)/page.tsx` share one source of truth.
 */
import type { Permiso } from "@/modules/auth/domain/permisos";

export const DASHBOARD_CARD_IDS = [
  "cierresPendientes",
  "archivoPlazoCumplido",
  "stockAlertas",
  "preparacionesIniciadas",
  "entregasPendientes",
  "recetasPorEstado",
  "usuariosPendientes",
] as const;

export type DashboardCardId = (typeof DASHBOARD_CARD_IDS)[number];

/** Every permiso required for each card: its query permiso plus its link target's when different. */
export const CARD_PERMISO: Record<DashboardCardId, readonly Permiso[]> = {
  cierresPendientes: ["cierres.ver"],
  archivoPlazoCumplido: ["archivo.destruccion.gestionar", "archivo.lotes.gestionar"],
  stockAlertas: ["stock.ver"],
  preparacionesIniciadas: ["preparaciones.iniciar"],
  entregasPendientes: ["entregas.registrar"],
  recetasPorEstado: ["recetas.crear"],
  usuariosPendientes: ["usuarios.listar"],
};

export function visibleDashboardCards(can: (permiso: Permiso) => boolean): DashboardCardId[] {
  return DASHBOARD_CARD_IDS.filter((id) => CARD_PERMISO[id].every(can));
}
