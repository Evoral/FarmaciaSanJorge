/**
 * Diffs the desired role set against current roles (DB trigger enforces >= 1 role, INV-U02).
 * Uses manual `auditRecord` per changed role because `defineCommand` only writes one row per call.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { record as auditRecord } from "@/shared/audit";
import { DomainError, NotFoundError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { codigoRolAsignableSchema, ROL_ADMINISTRADOR, ROL_DIRECTOR_TECNICO } from "../domain/roles";
import { resolverRolesAAsignar } from "./roles-asignables";
import { esAccionSobreSiMismo, quedariaSinAdministradores } from "../domain/reglas-admin";
import { lockUsuarioYAdministradoresActivos } from "../infrastructure/admin-guard";
import { loadUsuarioParaAccion, insertUsuarioRol, deleteUsuarioRol, tieneDesignacionDtVigente } from "../infrastructure/usuario-repository";

const cambiarRolesInput = z.object({
  usuarioId: uuid,
  roles: z.array(codigoRolAsignableSchema).min(1, "El usuario debe conservar al menos un rol.").max(50),
});

export type CambiarRolesInput = z.infer<typeof cambiarRolesInput>;

export const cambiarRolesCommand = defineCommand({
  name: "usuarios.roles.modificar",
  permiso: "usuarios.roles.modificar",
  input: cambiarRolesInput,
  audit: { skip: true, reason: "Audits one ASIGNAR_ROL/QUITAR_ROL row per changed role via manual auditRecord calls below, not a single command-level entry." },
  handler: async ({ tx, session, input }) => {
    // Lock before reading so concurrent role/estado changes serialize and last-admin sees committed roles.
    const { idsAdminsActivos } = await lockUsuarioYAdministradoresActivos(tx, session.tenantId, input.usuarioId);

    const actual = await loadUsuarioParaAccion(tx, session.tenantId, input.usuarioId);
    if (!actual) throw new NotFoundError("Usuario no encontrado.");

    const actuales = new Set<string>(actual.roles);
    const deseados = new Set<string>(input.roles);
    const aAgregar = [...deseados].filter((codigo) => !actuales.has(codigo));
    const aQuitar = actual.roles.filter((codigo) => !deseados.has(codigo));

    if (aAgregar.length === 0 && aQuitar.length === 0) {
      throw new DomainError("No hay cambios de roles para aplicar.");
    }

    await resolverRolesAAsignar(tx, session, aAgregar);

    if (aQuitar.includes(ROL_ADMINISTRADOR)) {
      if (esAccionSobreSiMismo(session.usuario.id, input.usuarioId)) {
        throw new DomainError("No podés quitarte tu propio rol de Administrador.");
      }
      if (actual.estado === "ACTIVO") {
        if (quedariaSinAdministradores(idsAdminsActivos, input.usuarioId)) {
          throw new DomainError("Debe existir al menos un administrador activo; no se puede quitar este rol.");
        }
      }
    }

    if (aQuitar.includes(ROL_DIRECTOR_TECNICO)) {
      if (await tieneDesignacionDtVigente(tx, session.tenantId, input.usuarioId)) {
        throw new DomainError("Este usuario tiene una designación de Director Técnico vigente. Cesá la designación antes de quitar el rol.");
      }
    }

    for (const rolCodigo of aAgregar) {
      await insertUsuarioRol(tx, { tenantId: session.tenantId, usuarioId: input.usuarioId, rolCodigo, asignadoPorId: session.usuario.id });
      await auditRecord(tx, {
        tenantId: session.tenantId,
        usuarioId: session.usuario.id,
        entidad: "usuario",
        entidadId: input.usuarioId,
        accion: TipoAccion.ASIGNAR_ROL,
        valorNuevo: { rol: rolCodigo },
      });
    }

    for (const rolCodigo of aQuitar) {
      await deleteUsuarioRol(tx, session.tenantId, input.usuarioId, rolCodigo);
      await auditRecord(tx, {
        tenantId: session.tenantId,
        usuarioId: session.usuario.id,
        entidad: "usuario",
        entidadId: input.usuarioId,
        accion: TipoAccion.QUITAR_ROL,
        valorAnterior: { rol: rolCodigo },
      });
    }

    return { output: { roles: input.roles } };
  },
});

export async function cambiarRoles(input: CambiarRolesInput): Promise<{ roles: string[] }> {
  return cambiarRolesCommand.execute(input);
}
