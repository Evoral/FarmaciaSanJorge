/**
 * Saves draft excipiente on a ficha before reservation (openspec/specs/excipiente-preparacion/spec.md); reserves nothing.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { decimalString, uuid } from "@/shared/validation";
import { unidadesParaExcipiente } from "./excipiente-preparacion";
import { getFichaParaIniciar, getPreparacionActivaDeFicha } from "../infrastructure/preparacion-repository";
import { listInsumosBorrador, upsertExcipienteBorrador } from "../infrastructure/borrador-repository";
import { getDrogaExcipiente } from "../infrastructure/insumos-repository";

const guardarExcipienteBorradorInput = z.object({
  fichaTecnicaId: uuid,
  drogaId: uuid.nullable(),
  cantidad: decimalString.optional(),
  porUnidad: z.boolean().default(false),
});

export const guardarExcipienteBorradorCommand = defineCommand({
  name: "preparaciones.excipienteBorrador.guardar",
  permiso: "preparaciones.confirmar",
  input: guardarExcipienteBorradorInput,
  audit: { entidad: "ficha_tecnica", accion: TipoAccion.MODIFICAR },
  handler: async ({ tx, session, input }) => {
    if (!(await getFichaParaIniciar(tx, session.tenantId, input.fichaTecnicaId))) throw new NotFoundError("Ficha técnica no encontrada.");
    if (await getPreparacionActivaDeFicha(tx, session.tenantId, input.fichaTecnicaId)) {
      throw new DomainError("El ítem ya tiene el stock reservado: recargá la página.");
    }
    if (input.drogaId) {
      const droga = await getDrogaExcipiente(tx, session.tenantId, input.drogaId);
      if (!droga?.esExcipiente || !droga.vigente) throw new DomainError("Elegí un excipiente del listado.", { fields: ["excipienteDrogaId"] });
      // A droga cannot be both the excipiente and an insumo.
      if ((await listInsumosBorrador(tx, session.tenantId, input.fichaTecnicaId)).some((i) => i.drogaId === input.drogaId)) {
        throw new DomainError(`${droga.nombre} ya está cargado como material o insumo: no lo elijas también como excipiente.`, { fields: ["excipienteDrogaId"] });
      }
    }
    if (input.cantidad && !input.cantidad.greaterThan(0)) throw new DomainError("La cantidad debe ser mayor que 0.", { fields: ["excipienteCantidad"] });
    if (input.porUnidad) await unidadesParaExcipiente(tx, session.tenantId, input.fichaTecnicaId);

    const nuevo = { drogaId: input.drogaId, cantidad: input.cantidad?.toString() ?? null, porUnidad: input.porUnidad };
    const anterior = await upsertExcipienteBorrador(tx, { tenantId: session.tenantId, fichaTecnicaId: input.fichaTecnicaId, ...nuevo, actualizadoPorId: session.usuario.id });
    return {
      output: nuevo,
      audit: { entidadId: input.fichaTecnicaId, valorAnterior: anterior ? { excipienteBorrador: anterior } : null, valorNuevo: { excipienteBorrador: nuevo } },
    };
  },
});

export async function guardarExcipienteBorrador(input: z.input<typeof guardarExcipienteBorradorInput>): Promise<{ drogaId: string | null; cantidad: string | null; porUnidad: boolean }> {
  return guardarExcipienteBorradorCommand.execute(input);
}
