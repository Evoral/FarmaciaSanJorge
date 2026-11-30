import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { listDesignaciones as listDesignacionesRepo } from "../infrastructure/designacion-repository";
import type { ListDesignacionesResult } from "../infrastructure/designacion-repository";

const listDesignacionesInput = z.object({
  soloVigentes: z.boolean().optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});

export type ListDesignacionesInput = z.infer<typeof listDesignacionesInput>;

export const listDesignacionesQuery = defineQuery({
  name: "dt.listar",
  permiso: "dt.designar",
  input: listDesignacionesInput,
  handler: async ({ tx, session, input }) => {
    return listDesignacionesRepo(tx, {
      tenantId: session.tenantId,
      soloVigentes: input.soloVigentes,
      page: input.page,
      pageSize: input.pageSize,
    });
  },
});

export async function listDesignaciones(input: ListDesignacionesInput): Promise<ListDesignacionesResult> {
  return listDesignacionesQuery.execute(input);
}
