/**
 * Generates the single etiqueta for a CONFIRMADA preparación (DB trigger enforces CONFIRMADA; unique constraint allows at most one).
 * Refuses if the receta is ANULADA or its asiento is sin efecto (openspec/specs/reserva-stock-preparacion/spec.md R22).
 */
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { armarContenidoEtiqueta, formatearContenidoEtiqueta, motivoEtiquetaNoImprimible } from "../domain/etiqueta";
import {
  getPreparacionParaEtiqueta,
  getEtiquetaExistente,
  getIncluirExcipientesEnEtiqueta,
  insertEtiqueta,
} from "../infrastructure/etiqueta-repository";

const generarEtiquetaInput = z.object({ preparacionId: uuid });

export interface GenerarEtiquetaInput {
  preparacionId: string;
}

export const generarEtiquetaCommand = defineCommand({
  name: "etiquetas.generar",
  permiso: "etiquetas.generar",
  input: generarEtiquetaInput,
  audit: { entidad: "etiqueta", accion: TipoAccion.CREAR },
  handler: async ({ tx, session, input }) => {
    const etiqueta = await generarEtiquetaEnTx(tx, session.tenantId, input.preparacionId);

    return {
      output: { id: etiqueta.id },
      audit: {
        entidadId: etiqueta.id,
        valorNuevo: { preparacionId: input.preparacionId, preparacion: etiqueta.preparacion },
      },
    };
  },
});

export async function generarEtiquetaEnTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  preparacionId: string,
  incluirExcipientes?: boolean,
): Promise<{ id: string; preparacion: string }> {
  const existente = await getEtiquetaExistente(tx, tenantId, preparacionId);
  if (existente) {
    throw new DomainError("Ya existe una etiqueta generada para esta preparación.");
  }

  const datos = await getPreparacionParaEtiqueta(tx, tenantId, preparacionId);
  if (!datos) {
    throw new NotFoundError("La preparación no existe o no está CONFIRMADA: solo se puede generar la etiqueta de una preparación confirmada.");
  }
  const motivo = motivoEtiquetaNoImprimible(datos);
  if (motivo) throw new DomainError(motivo);

  const conExcipientes = incluirExcipientes ?? (await getIncluirExcipientesEnEtiqueta(tx, tenantId));
  const contenido = formatearContenidoEtiqueta(armarContenidoEtiqueta(datos, { incluirExcipientes: conExcipientes }));
  const etiqueta = await insertEtiqueta(tx, tenantId, preparacionId, contenido);
  return {
    id: etiqueta.id,
    preparacion: `${datos.itemDescripcion ?? datos.formaFarmaceutica}${datos.asientoNumeroCorrelativo ? ` — asiento Nº ${datos.asientoNumeroCorrelativo}` : ""}`,
  };
}

export async function generarEtiqueta(input: GenerarEtiquetaInput): Promise<{ id: string }> {
  return generarEtiquetaCommand.execute(input);
}
