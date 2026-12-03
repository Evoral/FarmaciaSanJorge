/**
 * Generic code-based identification and uniqueness check for cuentas de sector
 * (openspec/specs/cuentas-de-sector/spec.md): every candidate hash is checked in
 * parallel with no early exit so two matches yield `AMBIGUA`.
 */
import type { Prisma } from "@/generated/prisma/client";
import { ValidationError } from "@/shared/errors";
import { verifyPassword } from "../../domain/password";
import type { ClaveDePrueba, IdentificadorDeEmpleado, MetodoVerificacion } from "../../domain/verificacion/metodo";
import { loadCredencialHashesDeOperadores, loadCredencialHashesDeOtros } from "../../infrastructure/verificacion/fuente-credencial";

export interface ContextoIdentificacion {
  tx: Prisma.TransactionClient;
  tenantId: string;
}

export interface FuenteDeCodigos {
  candidatos(tx: Prisma.TransactionClient, tenantId: string): Promise<{ usuarioId: string; hash: string }[]>;
  hashesDeOtros(tx: Prisma.TransactionClient, tenantId: string, usuarioId: string): Promise<string[]>;
}

export function fuenteCredencial(metodo: MetodoVerificacion): FuenteDeCodigos {
  return {
    candidatos: (tx, tenantId) => loadCredencialHashesDeOperadores(tx, tenantId, metodo),
    hashesDeOtros: (tx, tenantId, usuarioId) => loadCredencialHashesDeOtros(tx, tenantId, usuarioId, metodo),
  };
}

export function identificadorPorCodigo<M extends MetodoVerificacion>(
  metodo: M,
  clave: ClaveDePrueba<M>,
  fuente: FuenteDeCodigos,
  opciones?: { longitudMinima?: number },
): IdentificadorDeEmpleado<M, ContextoIdentificacion> {
  return {
    metodo,
    async identificar({ tx, tenantId }, prueba) {
      const codigo = prueba[clave];
      if (typeof codigo !== "string") return { ok: false, motivo: "NO_RECONOCIDA" };
      if (opciones?.longitudMinima && codigo.length < opciones.longitudMinima) {
        return { ok: false, motivo: "NO_RECONOCIDA" };
      }
      const candidatos = await fuente.candidatos(tx, tenantId);
      const coincide = await Promise.all(candidatos.map((candidato) => verifyPassword(candidato.hash, codigo)));
      const encontrados = candidatos.filter((_, indice) => coincide[indice]);
      if (encontrados.length === 1) return { ok: true, usuarioId: encontrados[0]!.usuarioId };
      return { ok: false, motivo: encontrados.length === 0 ? "NO_RECONOCIDA" : "AMBIGUA" };
    },
  };
}

export async function assertCodigoDisponible(
  fuente: FuenteDeCodigos,
  tx: Prisma.TransactionClient,
  tenantId: string,
  usuarioId: string,
  codigo: string,
  opciones: { mensaje: string; campo: string },
): Promise<void> {
  const hashes = await fuente.hashesDeOtros(tx, tenantId, usuarioId);
  const coincidencias = await Promise.all(hashes.map((hash) => verifyPassword(hash, codigo)));
  if (coincidencias.some(Boolean)) {
    throw new ValidationError(opciones.mensaje, { fields: [opciones.campo] });
  }
}
