/** Idempotently marks an etiqueta as printed (first print timestamp/author is preserved). */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { uuid } from "@/shared/validation";
import { marcarEtiquetaImpresa as marcarEtiquetaImpresaRepo } from "../infrastructure/preparacion-repository";

const marcarEtiquetaImpresaInput = z.object({ etiquetaId: uuid });

export const marcarEtiquetaImpresaCommand = defineCommand({
  name: "etiquetas.marcarImpresa",
  permiso: "etiquetas.imprimir",
  input: marcarEtiquetaImpresaInput,
  audit: { skip: true, reason: "La impresión de etiquetas está explícitamente excluida de la auditoría (plan §14, INV-A01)." },
  handler: async ({ tx, session, input }) => {
    await marcarEtiquetaImpresaRepo(tx, session.tenantId, input.etiquetaId, session.usuario.id);
    return { output: { id: input.etiquetaId } };
  },
});

export async function marcarEtiquetaImpresa(etiquetaId: string): Promise<{ id: string }> {
  return marcarEtiquetaImpresaCommand.execute({ etiquetaId });
}
