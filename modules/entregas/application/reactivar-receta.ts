/**
 * `reactivarReceta` (openspec/specs/retiro-vencido/spec.md RV4-RV6): returns a RETIRO_VENCIDO receta to PREPARADA (INV-R08
 * backstop). Locks the receta before reading; if any preparado is vencido, verifies a DT co-firma inside this transaction
 * and returns `{ ok: false }` on rejection so failed-attempt lockout and audit commit instead of rolling back.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { record as auditRecord } from "@/shared/audit";
import { DomainError, InvariantViolationError, NotFoundError, ValidationError, mapDbError } from "@/shared/errors";
import { mensajeGlobalParaInvariante } from "@/shared/errors/mensajes-invariantes";
import { formatFechaIso } from "@/shared/format/fecha";
import { uuid } from "@/shared/validation";
import { verificarCoFirmaDtEnTx } from "@/modules/stock/application/verificar-co-firma-dt";
import {
  MENSAJE_REACTIVAR_ARCHIVADA,
  MENSAJE_REACTIVAR_REQUIERE_CO_FIRMA,
  camposFaltantesCoFirma,
  preparadosVencidos,
  validarReactivar,
} from "../domain/retiro-vencido";
import {
  actualizarEstadoReceta,
  getPreparadosConVencimiento,
  getRecetaParaEntrega,
  getRetiroVencidoDeReceta,
  jornadaActualTenant,
  lockRecetaParaAccion,
} from "../infrastructure/entrega-repository";

const reactivarRecetaInput = z.object({
  recetaId: uuid,
  /** Required only when a preparado is vencido (RV5). */
  dtUsuarioId: uuid.optional(),
  /** Checked server-side; never stored or audited. */
  dtPassword: z.string().min(1).optional(),
});

export type ReactivarRecetaInput = z.input<typeof reactivarRecetaInput>;

export type ReactivarRecetaResult = { ok: true; recetaId: string; autorizadoPorId: string | null } | { ok: false; message: string };

/** Maps INV-R08 in case the receta was archived concurrently. */
function mensajeParaInvariante(codigo: string): string {
  if (codigo === "INV-R08") return MENSAJE_REACTIVAR_ARCHIVADA;
  return mensajeGlobalParaInvariante(codigo) ?? "No se pudo reactivar la receta.";
}

export const reactivarRecetaCommand = defineCommand<z.output<typeof reactivarRecetaInput>, ReactivarRecetaResult>({
  name: "entregas.reactivar",
  permiso: "entregas.registrar",
  input: reactivarRecetaInput,
  audit: {
    skip: true,
    reason: "Audits CAMBIAR_ESTADO of the receta manually, only on success; a rejected co-firma is audited inside verificarCoFirmaDtEnTx.",
  },
  handler: async ({ tx, session, input }) => {
    const locked = await lockRecetaParaAccion(tx, session.tenantId, input.recetaId);
    if (!locked) throw new NotFoundError("Receta no encontrada.");

    const receta = await getRecetaParaEntrega(tx, session.tenantId, input.recetaId);
    const retiro = await getRetiroVencidoDeReceta(tx, session.tenantId, input.recetaId);
    if (!receta || !retiro) throw new NotFoundError("Receta no encontrada.");
    validarReactivar({ estado: receta.estado, loteArchivoId: retiro.loteArchivoId });

    const jornada = await jornadaActualTenant(tx, session.tenantId);
    const vencidos = preparadosVencidos(await getPreparadosConVencimiento(tx, session.tenantId, input.recetaId), jornada);

    let autorizadoPorId: string | undefined;
    if (vencidos.length > 0) {
      const faltantes = camposFaltantesCoFirma(input);
      if (faltantes.length > 0) throw new ValidationError(MENSAJE_REACTIVAR_REQUIERE_CO_FIRMA, { fields: faltantes });
      const coFirma = await verificarCoFirmaDtEnTx(tx, session, { dtUsuarioId: input.dtUsuarioId!, password: input.dtPassword! });
      if (!coFirma.ok) return { output: { ok: false, message: coFirma.message } };
      autorizadoPorId = coFirma.dtUsuarioId;
    }

    try {
      await actualizarEstadoReceta(tx, session.tenantId, input.recetaId, "PREPARADA");
      await auditRecord(tx, {
        tenantId: session.tenantId,
        usuarioId: session.usuario.id,
        entidad: "receta",
        entidadId: input.recetaId,
        accion: TipoAccion.CAMBIAR_ESTADO,
        valorAnterior: { estadoReceta: "RETIRO_VENCIDO" },
        valorNuevo: {
          estadoReceta: "PREPARADA",
          ...(vencidos.length > 0 ? { preparadosVencidos: vencidos.map((v) => `${v.etiqueta} (venció el ${formatFechaIso(v.fechaVencimiento)})`) } : {}),
        },
        ...(autorizadoPorId ? { autorizadoPorId } : {}),
        contexto: { origen: "reactivar-retiro-vencido" },
      });
    } catch (e) {
      const mapped = mapDbError(e);
      if (mapped instanceof InvariantViolationError) {
        throw new DomainError(mensajeParaInvariante(mapped.invariantCode), { cause: mapped });
      }
      throw mapped;
    }

    return { output: { ok: true, recetaId: input.recetaId, autorizadoPorId: autorizadoPorId ?? null } };
  },
});

export async function reactivarReceta(input: ReactivarRecetaInput): Promise<{ recetaId: string }> {
  const result = await reactivarRecetaCommand.execute(input);
  if (!result.ok) throw new DomainError(result.message, { fields: ["dtPassword"] });
  return { recetaId: result.recetaId };
}
