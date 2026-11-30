/**
 * Append-only persistence for `fsj.consulta_ayuda` (plus `util` rating);
 * no read/list/delete functions exist because the owner reviews logs via SQL.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { ResultadoConsulta } from "../domain/consulta-ayuda";

export type DatosInsertarConsultaAyuda = {
  readonly tenantId: string;
  readonly usuarioId: string;
  readonly conversacionId: string;
  readonly pregunta: string;
  readonly respuesta: string | null;
  readonly entradaId: string | null;
  readonly resultado: ResultadoConsulta;
};

export async function insertarConsultaAyuda(
  tx: Prisma.TransactionClient,
  datos: DatosInsertarConsultaAyuda
): Promise<{ id: string }> {
  return tx.consultaAyuda.create({
    data: {
      tenantId: datos.tenantId,
      usuarioId: datos.usuarioId,
      conversacionId: datos.conversacionId,
      pregunta: datos.pregunta,
      respuesta: datos.respuesta,
      entradaId: datos.entradaId,
      resultado: datos.resultado,
    },
    select: {
      id: true,
    },
  });
}

export type ParametrosCalificarConsultaAyuda = {
  readonly id: string;
  readonly usuarioId: string;
  readonly util: boolean;
  readonly tenantId: string;
};

export async function calificarConsultaAyuda(
  tx: Prisma.TransactionClient,
  { id, usuarioId, util, tenantId }: ParametrosCalificarConsultaAyuda
): Promise<boolean> {
  const { count } = await tx.consultaAyuda.updateMany({
    where: {
      id,
      usuarioId,
      tenantId,
    },
    data: {
      util,
    },
  });
  return count === 1;
}
