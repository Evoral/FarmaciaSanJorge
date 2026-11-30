/**
 * `registrarEntrega` (openspec/specs/pago-receta/spec.md P3/P4, openspec/specs/envios-repartidores/spec.md E1-E4):
 * locks the receta before reading, then writes in DB-invariant order: save `domicilio_entrega` if missing (ENVIO) ->
 * insert entrega (INV-ENT-002) -> mark paid if requested (INV-R14) -> update receta estado.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { record as auditRecord } from "@/shared/audit";
import { DomainError, InvariantViolationError, NotFoundError, mapDbError } from "@/shared/errors";
import { mensajeGlobalParaInvariante } from "@/shared/errors/mensajes-invariantes";
import { uuid } from "@/shared/validation";
import { domicilioPacienteOpcional } from "@/modules/recetas/domain/receta";
import {
  MODALIDADES_ENTREGA,
  MENSAJE_ENTREGA_REQUIERE_PAGO,
  puedeRegistrarEntrega,
  estadoDestinoEntrega,
  validarTieneItemsEntregables,
  entregaExigePago,
  validarPagoAlEntregar,
  mensajeRepartidorSegunModalidad,
  resolverDomicilioParaEnvio,
  domicilioDeEnvio,
  MENSAJE_RETIRO_CON_DOMICILIO,
  validarRepartidorAsignable,
} from "../domain/entrega";
import {
  lockRecetaParaAccion,
  getRecetaParaEntrega,
  getItemsParaEntrega,
  actualizarEstadoReceta,
  insertEntrega,
  marcarRecetaPagada,
  actualizarDomicilioReceta,
  getRepartidorParaAsignar,
} from "../infrastructure/entrega-repository";

const registrarEntregaInput = z
  .object({
    recetaId: uuid,
    modalidad: z.enum(MODALIDADES_ENTREGA),
    /** Raise-only: marks the receta paid without altering an existing payment record. */
    pagada: z.boolean().default(false),
    repartidorId: uuid.optional(),
    /** E4: accepted only for an ENVIO when the receta has no domicilio yet. */
    domicilio: domicilioPacienteOpcional,
  })
  .superRefine((input, ctx) => {
    const mensaje = mensajeRepartidorSegunModalidad(input.modalidad, input.repartidorId);
    if (mensaje) ctx.addIssue({ code: "custom", message: mensaje, path: ["repartidorId"] });
    if (input.modalidad === "RETIRO_PRESENCIAL" && input.domicilio) {
      ctx.addIssue({ code: "custom", message: MENSAJE_RETIRO_CON_DOMICILIO, path: ["domicilio"] });
    }
  });

export type RegistrarEntregaInput = z.input<typeof registrarEntregaInput>;

/** Catches INV-ENT-002/INV-R14 inside the handler so race-condition invariant errors get domain messages before transaction exit. */
function mensajeParaInvariante(codigo: string): string {
  if (codigo === "INV-ENT-002") return "No se pudo registrar la entrega: falta el registro de entrega correspondiente.";
  if (codigo === "INV-R14") return MENSAJE_ENTREGA_REQUIERE_PAGO;
  return mensajeGlobalParaInvariante(codigo) ?? "No se pudo registrar la entrega.";
}

export const registrarEntregaCommand = defineCommand({
  name: "entregas.registrar",
  permiso: "entregas.registrar",
  input: registrarEntregaInput,
  audit: { entidad: "entrega", accion: TipoAccion.CAMBIAR_ESTADO },
  handler: async ({ tx, session, input }) => {
    const locked = await lockRecetaParaAccion(tx, session.tenantId, input.recetaId);
    if (!locked) throw new NotFoundError("Receta no encontrada.");

    const receta = await getRecetaParaEntrega(tx, session.tenantId, input.recetaId);
    if (!receta) throw new NotFoundError("Receta no encontrada.");

    if (!puedeRegistrarEntrega(receta.estado)) {
      throw new DomainError(`La receta está en estado ${receta.estado}: no admite registrar una entrega.`);
    }

    const items = await getItemsParaEntrega(tx, session.tenantId, input.recetaId);
    validarTieneItemsEntregables(items);

    let domicilioNuevo: string | null = null;
    if (input.modalidad === "ENVIO") {
      domicilioNuevo = resolverDomicilioParaEnvio(domicilioDeEnvio(receta.domicilioPaciente, receta.domicilioEntrega), input.domicilio);
      validarRepartidorAsignable(await getRepartidorParaAsignar(tx, session.tenantId, input.repartidorId!));
    }

    if (entregaExigePago(input.modalidad)) {
      validarPagoAlEntregar({ yaPagada: receta.pagada, pagarAhora: input.pagada });
    }

    try {
      // E4: persist `domicilio_entrega` (never `domicilio_paciente`) before inserting the entrega.
      if (domicilioNuevo !== null) {
        await actualizarDomicilioReceta(tx, session.tenantId, input.recetaId, domicilioNuevo);
        await auditRecord(tx, {
          tenantId: session.tenantId,
          usuarioId: session.usuario.id,
          entidad: "receta",
          entidadId: input.recetaId,
          accion: TipoAccion.MODIFICAR,
          valorAnterior: { domicilioEntrega: receta.domicilioEntrega },
          valorNuevo: { domicilioEntrega: domicilioNuevo },
          contexto: { origen: "entrega" },
        });
      }

      const entrega = await insertEntrega(tx, {
        tenantId: session.tenantId,
        recetaId: input.recetaId,
        modalidad: input.modalidad,
        entregadaPorId: session.usuario.id,
        repartidorId: input.repartidorId,
      });

      const marcarPago = input.pagada && !receta.pagada;
      if (marcarPago) {
        await marcarRecetaPagada(tx, session.tenantId, input.recetaId, session.usuario.id);
        await auditRecord(tx, {
          tenantId: session.tenantId,
          usuarioId: session.usuario.id,
          entidad: "receta",
          entidadId: input.recetaId,
          accion: TipoAccion.MODIFICAR,
          valorAnterior: { pagada: false },
          valorNuevo: { pagada: true },
          contexto: { origen: "entrega" },
        });
      }

      const estadoDestino = estadoDestinoEntrega(input.modalidad);
      await actualizarEstadoReceta(tx, session.tenantId, input.recetaId, estadoDestino);

      return {
        output: { id: entrega.id, recetaId: input.recetaId, estado: estadoDestino },
        audit: {
          entidadId: entrega.id,
          valorAnterior: { estadoReceta: receta.estado, pagada: receta.pagada },
          valorNuevo: {
            modalidad: input.modalidad,
            estadoReceta: estadoDestino,
            pagada: receta.pagada || marcarPago,
            ...(input.repartidorId ? { repartidorId: input.repartidorId } : {}),
          },
        },
      };
    } catch (e) {
      const mapped = mapDbError(e);
      if (mapped instanceof InvariantViolationError) {
        throw new DomainError(mensajeParaInvariante(mapped.invariantCode), { cause: mapped });
      }
      throw mapped;
    }
  },
});

export async function registrarEntrega(input: RegistrarEntregaInput): Promise<{ id: string; recetaId: string; estado: string }> {
  return registrarEntregaCommand.execute(input);
}
