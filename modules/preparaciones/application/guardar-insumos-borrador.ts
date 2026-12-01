/**
 * Replaces draft material/insumos on a ficha before reservation (openspec/specs/insumos-preparacion/spec.md);
 * Material may hold a pre-filled quantity without a droga.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { decimalString, uuid } from "@/shared/validation";
import { TIPOS_INSUMO } from "../domain/insumo";
import { validarInsumosEnTx } from "./insumos-preparacion";
import { getFichaParaIniciar, getPreparacionActivaDeFicha } from "../infrastructure/preparacion-repository";
import { getExcipienteBorrador, reemplazarInsumosBorrador } from "../infrastructure/borrador-repository";

export const INSUMOS_MAX = 30;

const guardarInsumosBorradorInput = z.object({
  fichaTecnicaId: uuid,
  insumos: z
    .array(
      z.object({
        tipo: z.enum(TIPOS_INSUMO),
        drogaId: uuid.nullable(),
        cantidad: decimalString.optional(),
      }),
    )
    .max(INSUMOS_MAX),
});

export const guardarInsumosBorradorCommand = defineCommand({
  name: "preparaciones.insumosBorrador.guardar",
  permiso: "preparaciones.confirmar",
  input: guardarInsumosBorradorInput,
  audit: { entidad: "ficha_tecnica", accion: TipoAccion.MODIFICAR },
  handler: async ({ tx, session, input }) => {
    if (!(await getFichaParaIniciar(tx, session.tenantId, input.fichaTecnicaId))) throw new NotFoundError("Ficha técnica no encontrada.");
    if (await getPreparacionActivaDeFicha(tx, session.tenantId, input.fichaTecnicaId)) {
      throw new DomainError("El ítem ya tiene el stock reservado: recargá la página.");
    }
    // Only Material keeps a quantity without a droga (pre-filled capsule count).
    const filas = input.insumos.filter((i) => i.drogaId || (i.tipo === "MATERIAL" && i.cantidad));
    const excipiente = await getExcipienteBorrador(tx, session.tenantId, input.fichaTecnicaId);
    await validarInsumosEnTx(tx, session.tenantId, filas, excipiente?.drogaId ?? null);

    const nuevo = filas.map((i) => ({ tipo: i.tipo, drogaId: i.drogaId, cantidad: i.cantidad?.toString() ?? null }));
    const anterior = await reemplazarInsumosBorrador(tx, { tenantId: session.tenantId, fichaTecnicaId: input.fichaTecnicaId, insumos: nuevo, actualizadoPorId: session.usuario.id });
    return {
      output: { insumos: nuevo },
      audit: { entidadId: input.fichaTecnicaId, valorAnterior: anterior.length > 0 ? { insumosBorrador: anterior } : null, valorNuevo: { insumosBorrador: nuevo } },
    };
  },
});

export async function guardarInsumosBorrador(input: z.input<typeof guardarInsumosBorradorInput>): Promise<{ insumos: { tipo: string; drogaId: string | null; cantidad: string | null }[] }> {
  return guardarInsumosBorradorCommand.execute(input);
}
