/**
 * `fsj.parametro` has composite PK `(tenant_id, clave)` and no surrogate UUID,
 * so `tenantId` is logged as `entidadId` with `clave` in `valorAnterior`/`valorNuevo`.
 */
import { z } from "zod";
import { defineCommand } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { PARAMETRO_CLAVES, PARAMETROS_REGISTRY } from "../domain/parametros-registry";
import { getParametroTenant, updateParametroValor } from "../infrastructure/parametro-repository";

const editarParametroInput = z.object({
  clave: z.enum(PARAMETRO_CLAVES),
  valor: z.string().trim().min(1, "Este campo no puede estar vacío."),
});

export type EditarParametroInput = z.infer<typeof editarParametroInput>;

export const editarParametroCommand = defineCommand({
  name: "parametros.editar",
  permiso: "config.editar",
  input: editarParametroInput,
  audit: { entidad: "parametro", accion: "MODIFICAR" },
  handler: async ({ tx, session, input }) => {
    const definicion = PARAMETROS_REGISTRY[input.clave];
    const validacion = definicion.validar(input.valor);
    if (!validacion.ok) {
      throw new DomainError(validacion.error);
    }
    const valorNormalizado = validacion.valor;

    const actual = await getParametroTenant(tx, session.tenantId, input.clave);
    if (!actual) {
      // Seeded per tenant by `fsj.crear_tenant_interno`; surface NotFoundError instead of Prisma P2025 if missing.
      throw new NotFoundError(`El parámetro "${input.clave}" no existe todavía para esta farmacia.`);
    }

    await updateParametroValor(tx, { tenantId: session.tenantId, clave: input.clave, valor: valorNormalizado });

    return {
      output: { clave: input.clave, valor: valorNormalizado },
      audit: {
        entidadId: session.tenantId,
        valorAnterior: { clave: input.clave, valor: actual.valor },
        valorNuevo: { clave: input.clave, valor: valorNormalizado },
      },
    };
  },
});

export async function editarParametro(input: EditarParametroInput): Promise<{ clave: string; valor: string }> {
  return editarParametroCommand.execute(input);
}
