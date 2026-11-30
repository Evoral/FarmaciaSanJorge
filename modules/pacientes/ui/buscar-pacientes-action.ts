"use server";

/** POST-only search action so identifying terms (nombre, apellido, DNI) never touch URLs or query strings. */
import { listPacientes } from "@/modules/pacientes/application/list-pacientes";
import { actionErrorMessage } from "@/shared/ui/action-error";
import type { ListPacientesResult } from "@/modules/pacientes/application/list-pacientes";

/** Type-only export so this remains valid under `"use server"` while respecting application-layer boundaries. */
export type PacienteListItem = ListPacientesResult["items"][number];

const PAGE_SIZE = 20;

export type BuscarPacientesState =
  | { status: "idle"; items: PacienteListItem[]; total: number }
  | { status: "error"; message: string; items: PacienteListItem[]; total: number }
  | { status: "success"; items: PacienteListItem[]; total: number };

export async function buscarPacientesAction(prevState: BuscarPacientesState, formData: FormData): Promise<BuscarPacientesState> {
  const q = String(formData.get("q") ?? "").trim();
  const estado = String(formData.get("estado") ?? "");
  const soloVigentes = estado === "baja" ? false : estado === "vigente" ? true : undefined;

  try {
    const result = await listPacientes({ search: q.length > 0 ? q : undefined, soloVigentes, page: 1, pageSize: PAGE_SIZE });
    return { status: "success", items: result.items, total: result.total };
  } catch (error) {
    const message = actionErrorMessage(error, "No se pudo buscar clientes.");
    return { status: "error", message, items: prevState.items, total: prevState.total };
  }
}
