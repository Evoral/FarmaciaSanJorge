/**
 * Enrolls or replaces the usuario's own HUELLA credential; the inline password check serves as proof of identity.
 * Reuses `auth.password.cambiar` (granted to every role). Cuentas de sector and admin-only usuarios have no huella.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { DomainError } from "@/shared/errors";
import { hashPassword, verifyPassword } from "../../domain/password";
import { validateCodigoHuella } from "../../domain/verificacion/metodos/huella";
import { loadEsSoloAdministrador, loadUsuarioParaPassword } from "../../infrastructure/usuario-repository";
import { listMetodosCredencialUsuario, upsertCredencialOperador } from "../../infrastructure/verificacion/credencial-operador-repository";
import { assertHuellaDisponible } from "./metodos/huella";

const registrarHuellaInput = z
  .object({
    passwordActual: z.string().min(1, "Ingresá tu contraseña actual."),
    huella: z.string(),
  })
  .superRefine((value, ctx) => {
    for (const error of validateCodigoHuella(value.huella)) {
      ctx.addIssue({ code: "custom", path: ["huella"], message: error });
    }
  });

export const registrarHuellaCommand = defineCommand({
  name: "auth.huella.registrar",
  permiso: "auth.password.cambiar",
  input: registrarHuellaInput,
  audit: { entidad: "usuario", accion: "MODIFICAR" },
  handler: async ({ tx, session, input }) => {
    const usuario = await loadUsuarioParaPassword(tx, session.usuario.id);
    if (!usuario) {
      throw new DomainError("No se pudo registrar la huella.");
    }
    if (session.sector || usuario.esSector) {
      throw new DomainError("Las cuentas de sector no usan huella.");
    }
    if (await loadEsSoloAdministrador(tx, session.usuario.id)) {
      throw new DomainError("El Administrador no usa huella.");
    }

    const actualMatches = await verifyPassword(usuario.passwordHash, input.passwordActual);
    if (!actualMatches) {
      throw new DomainError("La contraseña actual no es correcta.", { fields: ["passwordActual"] });
    }

    await assertHuellaDisponible(tx, session.tenantId, session.usuario.id, input.huella);

    const existentes = await listMetodosCredencialUsuario(tx, session.tenantId, session.usuario.id);
    const yaTenia = existentes.includes("HUELLA");

    const hash = await hashPassword(input.huella);
    await upsertCredencialOperador(tx, session.tenantId, session.usuario.id, "HUELLA", hash, new Date());

    return {
      output: {},
      audit: {
        entidadId: session.usuario.id,
        // Never log the huella code or its hash.
        motivo: yaTenia ? "Reemplazo de huella de operador por el propio usuario." : "Registro de huella de operador por el propio usuario.",
      },
    };
  },
});

export async function registrarHuella(passwordActual: string, huella: string): Promise<void> {
  await registrarHuellaCommand.execute({ passwordActual, huella });
}
