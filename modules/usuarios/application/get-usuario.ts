/** Returns `null` for unknown IDs and the hidden technical user alike so callers never distinguish them. */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { uuid } from "@/shared/validation";
import { metodosConCredencialInTx } from "@/modules/auth/application/verificacion/credenciales-usuario";
import type { MetodoConCredencial } from "@/modules/auth/domain/verificacion/catalogo";
import { getUsuarioDetalle, type UsuarioDetalle } from "../infrastructure/usuario-repository";

export type UsuarioConCredenciales = UsuarioDetalle & {
  credencialesOperador: MetodoConCredencial[];
};

const getUsuarioInput = z.object({ id: uuid });

export const getUsuarioQuery = defineQuery({
  name: "usuarios.ver",
  permiso: "usuarios.ver",
  input: getUsuarioInput,
  handler: async ({ tx, session, input }): Promise<UsuarioConCredenciales | null> => {
    const detalle = await getUsuarioDetalle(tx, session.tenantId, input.id);
    if (!detalle) return null;
    const credencialesOperador = await metodosConCredencialInTx(tx, session.tenantId, input.id);
    return { ...detalle, credencialesOperador };
  },
});

export async function getUsuario(id: string): Promise<UsuarioConCredenciales | null> {
  return getUsuarioQuery.execute({ id });
}
