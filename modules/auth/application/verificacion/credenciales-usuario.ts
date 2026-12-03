/**
 * Generic management of enrolled operador credentials stored in `fsj.credencial_operador`
 * (openspec/specs/cuentas-de-sector/spec.md): self-enrollment, status queries, and tx-level helpers
 * for other modules (such as `modules/usuarios`).
 */
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { defineCommand, defineQuery } from "@/shared/usecase";
import { hashPassword } from "../../domain/password";
import { esMetodoConCredencial, METODOS } from "../../domain/verificacion/catalogo";
import type { MetodoVerificacion } from "../../domain/verificacion/metodo";
import {
  deleteCredencialOperador,
  listMetodosCredencialUsuario,
  upsertCredencialOperador,
} from "../../infrastructure/verificacion/credencial-operador-repository";
import { assertAutogestionHabilitada } from "./autogestion-credencial";
import { entradaDe } from "./registro";

/** Lists the catalog credential methods currently enrolled for `usuarioId` inside an existing tx. */
export async function metodosConCredencialInTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  usuarioId: string,
): Promise<MetodoVerificacion[]> {
  const metodos = await listMetodosCredencialUsuario(tx, tenantId, usuarioId);
  return metodos.filter(esMetodoConCredencial);
}

/** Removes an enrolled credential for `usuarioId` inside an existing tx; returns deleted row count. */
export async function quitarCredencialOperadorInTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  usuarioId: string,
  metodo: MetodoVerificacion,
): Promise<number> {
  return deleteCredencialOperador(tx, tenantId, usuarioId, metodo);
}

export const metodosConCredencialQuery = defineQuery({
  name: "auth.credenciales.mias",
  permiso: "auth.password.cambiar",
  input: z.object({}),
  handler: async ({ tx, session }): Promise<MetodoVerificacion[]> => {
    return metodosConCredencialInTx(tx, session.tenantId, session.usuario.id);
  },
});

export async function metodosConCredencial(): Promise<MetodoVerificacion[]> {
  return metodosConCredencialQuery.execute({});
}

const registrarCredencialInput = z
  .object({
    metodo: z.string().refine(esMetodoConCredencial, "Método de verificación no admitido."),
    passwordActual: z.string().min(1, "Ingresá tu contraseña actual."),
    codigo: z.string(),
  })
  .superRefine((value, ctx) => {
    if (!esMetodoConCredencial(value.metodo)) return;
    const descripcion = METODOS[value.metodo];
    const [clave] = descripcion.claves;
    if (!clave) return;
    for (const error of descripcion.validar?.(value.codigo) ?? []) {
      ctx.addIssue({ code: "custom", path: [clave], message: error });
    }
  });

export type RegistrarCredencialInput = {
  metodo: MetodoVerificacion;
  passwordActual: string;
  codigo: string;
};

export const registrarCredencialOperadorCommand = defineCommand({
  name: "auth.credencial.registrar",
  permiso: "auth.password.cambiar",
  input: registrarCredencialInput,
  audit: { entidad: "usuario", accion: "MODIFICAR" },
  handler: async ({ tx, session, input }) => {
    const metodo = input.metodo as MetodoVerificacion;
    const etiqueta = METODOS[metodo].etiqueta;
    const etiquetaLower = etiqueta.toLowerCase();

    await assertAutogestionHabilitada(tx, session, input.passwordActual, {
      etiquetaCredencial: etiquetaLower,
      mensajeNoEncontrado: `No se pudo registrar ${etiquetaLower}.`,
    });

    const entrada = entradaDe(metodo);
    if (entrada.disponible) {
      await entrada.disponible(tx, session.tenantId, session.usuario.id, input.codigo);
    }

    const existentes = await metodosConCredencialInTx(tx, session.tenantId, session.usuario.id);
    const yaTenia = existentes.includes(metodo);

    const hash = await hashPassword(input.codigo);
    await upsertCredencialOperador(tx, session.tenantId, session.usuario.id, metodo, hash, new Date());

    return {
      output: {},
      audit: {
        entidadId: session.usuario.id,
        // Never log the credential code or its hash.
        motivo: yaTenia
          ? `Reemplazo de ${etiqueta} de operador por el propio usuario.`
          : `Registro de ${etiqueta} de operador por el propio usuario.`,
      },
    };
  },
});

export async function registrarCredencialOperador(input: RegistrarCredencialInput): Promise<void> {
  await registrarCredencialOperadorCommand.execute(input);
}
