import type { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { IdentificadorDeEmpleado, MetodoVerificacion, PruebaDe, RechazoIdentificacion } from "../../domain/verificacion/metodo";
import type { ContextoIdentificacion } from "./identificacion-por-codigo";
import { ENTRADA_HUELLA } from "./metodos/huella";
import { ENTRADA_PIN } from "./metodos/pin";

export interface EntradaServidor<M extends MetodoVerificacion> {
  readonly prueba: z.ZodType<PruebaDe<M>>;
  readonly identificador: IdentificadorDeEmpleado<M, ContextoIdentificacion>;
  readonly rechazo: Record<RechazoIdentificacion, string>;
  readonly rechazoGenerico: string;
  readonly disponible?: (tx: Prisma.TransactionClient, tenantId: string, usuarioId: string, codigo: string) => Promise<void>;
}

const REGISTRO: { [M in MetodoVerificacion]: EntradaServidor<M> } = {
  PIN: ENTRADA_PIN,
  HUELLA: ENTRADA_HUELLA,
};

export function entradaDe<M extends MetodoVerificacion>(metodo: M): EntradaServidor<M> {
  return REGISTRO[metodo];
}
