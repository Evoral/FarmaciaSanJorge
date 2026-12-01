/**
 * Read-only query for printing an etiqueta: refuses if the receta is ANULADA or asiento sin efecto
 * (openspec/specs/reserva-stock-preparacion/spec.md R22), and returns the persisted `etiqueta.contenido` snapshot
 * so reprints never rebuild from live data (openspec/specs/vencimiento-preparado/spec.md R7).
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { uuid } from "@/shared/validation";
import { DomainError, NotFoundError } from "@/shared/errors";
import { motivoEtiquetaNoImprimible } from "../domain/etiqueta";
import { getPreparacionParaEtiqueta, getEtiquetaParaImprimir as getEtiquetaParaImprimirRepo } from "../infrastructure/etiqueta-repository";
import type { EtiquetaParaImprimirDatos } from "../infrastructure/etiqueta-repository";

export type { EtiquetaParaImprimirDatos };

const getEtiquetaParaImprimirInput = z.object({ preparacionId: uuid });

export const getEtiquetaParaImprimirQuery = defineQuery({
  name: "etiquetas.imprimir.datos",
  permiso: "etiquetas.imprimir",
  input: getEtiquetaParaImprimirInput,
  handler: async ({ tx, session, input }): Promise<EtiquetaParaImprimirDatos> => {
    const etiqueta = await getEtiquetaParaImprimirRepo(tx, session.tenantId, input.preparacionId);
    if (!etiqueta) throw new NotFoundError("Todavía no se generó la etiqueta de esta preparación.");

    const datos = await getPreparacionParaEtiqueta(tx, session.tenantId, input.preparacionId);
    if (!datos) throw new NotFoundError("La preparación no está CONFIRMADA.");
    const motivo = motivoEtiquetaNoImprimible(datos);
    if (motivo) throw new DomainError(motivo);

    return { ...datos, etiquetaId: etiqueta.id, generadaEn: etiqueta.generadaEn, contenido: etiqueta.contenido, impresa: etiqueta.impresa };
  },
});

export async function getEtiquetaParaImprimir(preparacionId: string): Promise<EtiquetaParaImprimirDatos> {
  return getEtiquetaParaImprimirQuery.execute({ preparacionId });
}
