import type { Prisma } from "@/generated/prisma/client";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { DomainError } from "@/shared/errors";
import { verifyPassword } from "../../domain/password";
import { loadEsSoloAdministrador, loadUsuarioParaPassword } from "../../infrastructure/usuario-repository";

export async function assertAutogestionHabilitada(
  tx: Prisma.TransactionClient,
  session: AuthenticatedSession,
  passwordActual: string,
  opciones: { etiquetaCredencial: string; mensajeNoEncontrado: string },
) {
  const usuario = await loadUsuarioParaPassword(tx, session.usuario.id);
  if (!usuario) {
    throw new DomainError(opciones.mensajeNoEncontrado);
  }
  if (session.sector || usuario.esSector) {
    throw new DomainError(`Las cuentas de sector no usan ${opciones.etiquetaCredencial}.`);
  }
  if (await loadEsSoloAdministrador(tx, session.usuario.id)) {
    throw new DomainError(`El Administrador no usa ${opciones.etiquetaCredencial}.`);
  }
  const actualMatches = await verifyPassword(usuario.passwordHash, passwordActual);
  if (!actualMatches) {
    throw new DomainError("La contraseña actual no es correcta.", { fields: ["passwordActual"] });
  }
  return usuario;
}
