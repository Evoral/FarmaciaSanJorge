/**
 * Lists CONFIRMADA or DESCARTADA preparaciones with server-side filters (reuses `preparaciones.iniciar` permiso).
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { fechaIso } from "@/shared/validation";
import { filtroReceta, filtroRecetaInput } from "./filtro-receta-input";
import { listPreparaciones as listPreparacionesRepo } from "../infrastructure/preparacion-repository";
import type { PreparacionListItem } from "../infrastructure/preparacion-repository";

export type { PreparacionListItem };

const ESTADOS = ["CONFIRMADA", "DESCARTADA"] as const;
const listPreparacionesInput = z.object({
  estado: z.enum(ESTADOS).optional(),
  numeroInterno: z.string().trim().regex(/^\d{1,18}$/, "Debe ser un número de receta.").optional(),
  desde: fechaIso.optional(),
  hasta: fechaIso.optional(),
  ...filtroRecetaInput,
  sinEtiquetaImpresa: z.boolean().default(false),
  page: z.number().int().positive().default(1),
  pageSize: z.number().int().positive().max(100).default(20),
});

export type ListPreparacionesInput = z.input<typeof listPreparacionesInput>;

export interface ListPreparacionesOutput {
  items: PreparacionListItem[];
  total: number;
  page: number;
  pageSize: number;
  zonaHoraria: string;
}

export const listPreparacionesQuery = defineQuery({
  name: "preparaciones.listar",
  permiso: "preparaciones.iniciar",
  input: listPreparacionesInput,
  handler: async ({ tx, session, input }): Promise<ListPreparacionesOutput> => {
    const filtro = {
      tenantId: session.tenantId,
      numeroInterno: input.numeroInterno,
      desde: input.desde,
      hasta: input.hasta,
      ...filtroReceta(input),
      sinEtiquetaImpresa: input.sinEtiquetaImpresa,
    };
    const { items, total, zonaHoraria } = await listPreparacionesRepo(tx, { ...filtro, estado: input.estado, page: input.page, pageSize: input.pageSize });
    return { items, total, page: input.page, pageSize: input.pageSize, zonaHoraria };
  },
});

export async function listPreparaciones(input: ListPreparacionesInput = {}): Promise<ListPreparacionesOutput> {
  return listPreparacionesQuery.execute(input);
}
