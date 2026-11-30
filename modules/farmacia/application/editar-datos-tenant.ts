/**
 * Edits only the columns `fsj_app` is granted UPDATE on (openspec/specs/cuit-farmacia/spec.md).
 * `.strict()` rejects `zonaHoraria`, `fechaBaja`, and `fechaActivacionContralor`
 * as defense in depth alongside the DB column-level GRANT.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { NotFoundError } from "@/shared/errors";
import { nonEmptyString } from "@/shared/validation";
import { getTenantDetalle, updateDatosEditablesTenant } from "../infrastructure/tenant-repository";

const optionalText = z.string().trim().max(300).optional();

/** Matches `fsj.tenant.telefono_*` `varchar(40)`. */
const optionalTelefono = z.string().trim().max(40).optional();

export const editarDatosTenantInput = z
  .object({
    razonSocial: nonEmptyString,
    nombreFantasia: optionalText,
    domicilio: optionalText,
    matriculaFarmacia: optionalText,
    telefonoFijo: optionalTelefono,
    telefonoCelular: optionalTelefono,
    /** Omitted = unchanged. */
    cuit: nonEmptyString.max(20).optional(),
  })
  .strict();

export type EditarDatosTenantInput = z.infer<typeof editarDatosTenantInput>;

export const editarDatosTenantCommand = defineCommand({
  name: "farmacia.editarDatosTenant",
  permiso: "config.editar",
  input: editarDatosTenantInput,
  audit: { entidad: "tenant", accion: "MODIFICAR" },
  handler: async ({ tx, session, input }) => {
    const actual = await getTenantDetalle(tx, session.tenantId);
    if (!actual) throw new NotFoundError("No se encontró la farmacia.");

    const nombreFantasiaNuevo = input.nombreFantasia || null;
    const domicilioNuevo = input.domicilio || null;
    const matriculaFarmaciaNuevo = input.matriculaFarmacia || null;
    const telefonoFijoNuevo = input.telefonoFijo || null;
    const telefonoCelularNuevo = input.telefonoCelular || null;
    const cuitNuevo = input.cuit !== undefined && input.cuit !== actual.cuit ? input.cuit : undefined;

    await updateDatosEditablesTenant(tx, session.tenantId, {
      razonSocial: input.razonSocial,
      nombreFantasia: nombreFantasiaNuevo,
      domicilio: domicilioNuevo,
      matriculaFarmacia: matriculaFarmaciaNuevo,
      telefonoFijo: telefonoFijoNuevo,
      telefonoCelular: telefonoCelularNuevo,
      cuit: cuitNuevo,
    });

    return {
      output: { id: session.tenantId },
      audit: {
        entidadId: session.tenantId,
        valorAnterior: {
          razonSocial: actual.razonSocial,
          nombreFantasia: actual.nombreFantasia,
          domicilio: actual.domicilio,
          matriculaFarmacia: actual.matriculaFarmacia,
          telefonoFijo: actual.telefonoFijo,
          telefonoCelular: actual.telefonoCelular,
          ...(cuitNuevo !== undefined ? { cuit: actual.cuit } : {}),
        },
        valorNuevo: {
          razonSocial: input.razonSocial,
          nombreFantasia: nombreFantasiaNuevo,
          domicilio: domicilioNuevo,
          matriculaFarmacia: matriculaFarmaciaNuevo,
          telefonoFijo: telefonoFijoNuevo,
          telefonoCelular: telefonoCelularNuevo,
          ...(cuitNuevo !== undefined ? { cuit: cuitNuevo } : {}),
        },
      },
    };
  },
});

export async function editarDatosTenant(input: EditarDatosTenantInput): Promise<{ id: string }> {
  return editarDatosTenantCommand.execute(input);
}
