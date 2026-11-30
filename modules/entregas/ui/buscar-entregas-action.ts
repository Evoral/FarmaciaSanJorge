"use server";

/** Search Server Action for `/entregas`: sends patient search terms only via POST FormData, never in URL query strings. */
import { listEntregasPendientes } from "@/modules/entregas/application/list-entregas-pendientes";
import type { EntregaPendienteItem } from "@/modules/entregas/application/list-entregas-pendientes";
import { estadoFiltroEntregas } from "@/modules/entregas/domain/entrega";
import { actionErrorMessage } from "@/shared/ui/action-error";

const RESULTADOS_BUSQUEDA = 50;

export type BuscarEntregasState =
  | { status: "idle"; items: EntregaPendienteItem[]; total: number }
  | { status: "error"; message: string; items: EntregaPendienteItem[]; total: number }
  | { status: "success"; items: EntregaPendienteItem[]; total: number };

export async function buscarEntregasAction(prevState: BuscarEntregasState, formData: FormData): Promise<BuscarEntregasState> {
  const q = String(formData.get("q") ?? "").trim();
  const campo = (name: string) => String(formData.get(name) ?? "").trim() || undefined;
  const estado = campo("estado");
  try {
    const result = await listEntregasPendientes({
      search: q.length > 0 ? q : undefined,
      estado: estadoFiltroEntregas(estado),
      numeroInterno: campo("numero"),
      ingresoDesde: campo("ingresoDesde"),
      ingresoHasta: campo("ingresoHasta"),
      page: 1,
      pageSize: RESULTADOS_BUSQUEDA,
    });
    return { status: "success", items: result.items, total: result.total };
  } catch (error) {
    const message = actionErrorMessage(error, "No se pudo buscar entregas pendientes.");
    return { status: "error", message, items: prevState.items, total: prevState.total };
  }
}
