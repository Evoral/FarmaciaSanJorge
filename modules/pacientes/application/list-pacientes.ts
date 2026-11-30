/** Health-adjacent data: callers must never place `search` in a URL or query string. */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { listPacientes as listPacientesRepo } from "../infrastructure/paciente-repository";
import type { PacienteListItem as PacienteListItemRepo } from "../infrastructure/paciente-repository";
import { normalizarTelefonoWhatsappAR } from "../domain/recurrentes";

/** Raw `telefono` is omitted from client payloads; `whatsappUrl` is a deliberate external `wa.me` link, never logged or stored. */
export type PacienteListItem = Omit<PacienteListItemRepo, "telefono"> & { whatsappUrl: string | null };

/** Defined here (not re-exported from infrastructure/) so ui/ respects module boundary lint rules. */
export interface ListPacientesResult {
  items: PacienteListItem[];
  total: number;
  page: number;
  pageSize: number;
}

const listPacientesInput = z.object({
  search: z.string().trim().optional(),
  soloVigentes: z.boolean().optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});

export type ListPacientesInput = z.infer<typeof listPacientesInput>;

export const listPacientesQuery = defineQuery({
  name: "pacientes.listar",
  permiso: "pacientes.gestionar",
  input: listPacientesInput,
  handler: async ({ tx, session, input }): Promise<ListPacientesResult> => {
    const result = await listPacientesRepo(tx, {
      tenantId: session.tenantId,
      search: input.search,
      soloVigentes: input.soloVigentes,
      page: input.page,
      pageSize: input.pageSize,
    });
    return {
      ...result,
      items: result.items.map(({ telefono, ...paciente }) => {
        const numero = normalizarTelefonoWhatsappAR(telefono);
        return { ...paciente, whatsappUrl: numero ? `https://wa.me/${numero}` : null };
      }),
    };
  },
});

export async function listPacientes(input: ListPacientesInput): Promise<ListPacientesResult> {
  return listPacientesQuery.execute(input);
}
