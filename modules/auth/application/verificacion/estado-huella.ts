import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { listMetodosCredencialUsuario } from "../../infrastructure/verificacion/credencial-operador-repository";

export interface EstadoHuella {
  tieneHuella: boolean;
}

export const getEstadoHuellaQuery = defineQuery({
  name: "auth.huella.estado",
  permiso: "auth.password.cambiar",
  input: z.object({}),
  handler: async ({ tx, session }): Promise<EstadoHuella> => {
    const metodos = await listMetodosCredencialUsuario(tx, session.tenantId, session.usuario.id);
    return { tieneHuella: metodos.includes("HUELLA") };
  },
});

export async function getEstadoHuella(): Promise<EstadoHuella> {
  return getEstadoHuellaQuery.execute({});
}
