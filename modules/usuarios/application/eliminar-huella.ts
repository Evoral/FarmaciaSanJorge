/**
 * Removes a usuario's enrolled HUELLA credential (Administrador action in Usuarios › detalle).
 * Never logs or audits any credential hash.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { esAccionSobreSiMismo } from "../domain/reglas-admin";
import { lockUsuarioYAdministradoresActivos } from "../infrastructure/admin-guard";
import { eliminarCredencialHuellaDeUsuario, loadUsuarioParaRestablecerPin } from "../infrastructure/usuario-repository";

const eliminarHuellaInput = z.object({ usuarioId: uuid });

export type EliminarHuellaInput = z.infer<typeof eliminarHuellaInput>;

export const eliminarHuellaUsuarioCommand = defineCommand({
  name: "usuarios.huella.eliminar",
  permiso: "usuarios.credencial.restablecer",
  input: eliminarHuellaInput,
  audit: { entidad: "usuario", accion: "RESTABLECER_CREDENCIAL" },
  handler: async ({ tx, session, input }) => {
    if (esAccionSobreSiMismo(session.usuario.id, input.usuarioId)) {
      throw new DomainError("No podés eliminar tu propia huella desde acá. Reemplazala desde Mi cuenta.");
    }

    await lockUsuarioYAdministradoresActivos(tx, session.tenantId, input.usuarioId);

    const actual = await loadUsuarioParaRestablecerPin(tx, session.tenantId, input.usuarioId);
    if (!actual) throw new NotFoundError("Usuario no encontrado.");

    if (actual.estado === "BAJA") {
      throw new DomainError("El usuario está dado de baja. La baja es definitiva.");
    }
    if (actual.esSector) {
      throw new DomainError("Las cuentas de sector no usan huella.");
    }
    if (actual.soloAdministrador) {
      throw new DomainError("El Administrador no usa huella.");
    }

    const eliminadas = await eliminarCredencialHuellaDeUsuario(tx, session.tenantId, input.usuarioId);
    if (eliminadas === 0) {
      throw new DomainError("El usuario no tiene una huella registrada.");
    }

    return {
      output: {},
      audit: {
        entidadId: input.usuarioId,
        motivo: "Eliminación de huella de operador por el Administrador.",
        valorNuevo: { huella: "eliminada" },
      },
    };
  },
});

export async function eliminarHuellaUsuario(input: EliminarHuellaInput): Promise<void> {
  await eliminarHuellaUsuarioCommand.execute(input);
}
