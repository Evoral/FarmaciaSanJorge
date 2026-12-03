import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { fuentePin } from "../../../infrastructure/verificacion/fuente-pin";
import { assertCodigoDisponible, identificadorPorCodigo } from "../identificacion-por-codigo";
import type { EntradaServidor } from "../registro";

export const MENSAJE_PIN_NO_DISPONIBLE = "Ese PIN no se puede usar. Elegí otro.";

export const ENTRADA_PIN: EntradaServidor<"PIN"> = {
  prueba: z.object({ metodo: z.literal("PIN"), pin: z.string().min(1).max(64) }),
  identificador: identificadorPorCodigo("PIN", "pin", fuentePin),
  rechazo: {
    NO_RECONOCIDA: "El PIN no corresponde a ningún empleado habilitado.",
    AMBIGUA: "Ese PIN lo tiene más de un empleado. Cambialo desde «Mi cuenta» para poder identificarte.",
  },
  rechazoGenerico: "No se pudo identificar al empleado. Volvé a ingresar el PIN.",
};

export async function assertPinDisponible(tx: Prisma.TransactionClient, tenantId: string, usuarioId: string, pin: string): Promise<void> {
  return assertCodigoDisponible(fuentePin, tx, tenantId, usuarioId, pin, { mensaje: MENSAJE_PIN_NO_DISPONIBLE, campo: "pin" });
}
