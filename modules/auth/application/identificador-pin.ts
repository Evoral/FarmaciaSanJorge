/**
 * PIN identification for a cuenta de sector (openspec/specs/cuentas-de-sector/spec.md): no two usuarios share a PIN.
 * The PIN is an identifier here (no attempt counter/lockout); every candidate hash is checked in parallel with no early exit so two matches yield `AMBIGUA`.
 */
import type { Prisma } from "@/generated/prisma/client";
import { verifyPassword } from "../domain/password";
import type { IdentificadorDeEmpleado } from "../domain/verificacion-identidad";
import { loadPinHashesDeOperadores } from "../infrastructure/usuario-repository";

export interface ContextoIdentificacion {
  tx: Prisma.TransactionClient;
  tenantId: string;
}

export const identificadorPin: IdentificadorDeEmpleado<"PIN", ContextoIdentificacion> = {
  metodo: "PIN",
  async identificar({ tx, tenantId }, prueba) {
    const candidatos = await loadPinHashesDeOperadores(tx, tenantId);
    const coincide = await Promise.all(candidatos.map((candidato) => verifyPassword(candidato.pinHash, prueba.pin)));
    const encontrados = candidatos.filter((_, indice) => coincide[indice]);
    if (encontrados.length === 1) return { ok: true, usuarioId: encontrados[0]!.id };
    return { ok: false, motivo: encontrados.length === 0 ? "NO_RECONOCIDA" : "AMBIGUA" };
  },
};
