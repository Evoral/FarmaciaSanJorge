/**
 * Removes a usuario's enrolled optional operador credential (Administrador action in Usuarios › detalle).
 * Delegates the cross-module table delete to `modules/auth` inside this command's transaction; never logs hashes.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { quitarCredencialOperadorInTx } from "@/modules/auth/application/verificacion/credenciales-usuario";
import { esMetodoConCredencial, METODOS } from "@/modules/auth/domain/verificacion/catalogo";
import type { MetodoVerificacion } from "@/modules/auth/domain/verificacion/metodo";
import { esAccionSobreSiMismo } from "../domain/reglas-admin";
import { lockUsuarioYAdministradoresActivos } from "../infrastructure/admin-guard";
import { loadUsuarioParaRestablecerPin } from "../infrastructure/usuario-repository";

const eliminarCredencialInput = z.object({
  usuarioId: uuid,
  metodo: z.string().refine(esMetodoConCredencial, "Método de verificación no admitido."),
});

export interface EliminarCredencialInput {
  usuarioId: string;
  metodo: MetodoVerificacion;
}

export const eliminarCredencialOperadorCommand = defineCommand({
  name: "usuarios.credencial.eliminar",
  permiso: "usuarios.credencial.restablecer",
  input: eliminarCredencialInput,
  audit: { entidad: "usuario", accion: "RESTABLECER_CREDENCIAL" },
  handler: async ({ tx, session, input }) => {
    const metodo = input.metodo as MetodoVerificacion;
    const etiqueta = METODOS[metodo].etiqueta;
    const etiquetaLower = etiqueta.toLowerCase();

    if (esAccionSobreSiMismo(session.usuario.id, input.usuarioId)) {
      throw new DomainError("No podés eliminar tu propia credencial desde acá. Reemplazala desde Mi cuenta.");
    }

    await lockUsuarioYAdministradoresActivos(tx, session.tenantId, input.usuarioId);

    const actual = await loadUsuarioParaRestablecerPin(tx, session.tenantId, input.usuarioId);
    if (!actual) throw new NotFoundError("Usuario no encontrado.");

    if (actual.estado === "BAJA") {
      throw new DomainError("El usuario está dado de baja. La baja es definitiva.");
    }
    if (actual.esSector) {
      throw new DomainError(`Las cuentas de sector no usan ${etiquetaLower}.`);
    }
    if (actual.soloAdministrador) {
      throw new DomainError(`El Administrador no usa ${etiquetaLower}.`);
    }

    const eliminadas = await quitarCredencialOperadorInTx(tx, session.tenantId, input.usuarioId, metodo);
    if (eliminadas === 0) {
      throw new DomainError(`El usuario no tiene ${etiqueta} registrada.`);
    }

    return {
      output: {},
      audit: {
        entidadId: input.usuarioId,
        motivo: `Eliminación de ${etiqueta} de operador por el Administrador.`,
        valorNuevo: { metodo, estado: "eliminada" },
      },
    };
  },
});

export async function eliminarCredencialOperador(input: EliminarCredencialInput): Promise<void> {
  await eliminarCredencialOperadorCommand.execute(input);
}
