import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { HUELLA_LONGITUD_MAXIMA, HUELLA_LONGITUD_MINIMA } from "../../../domain/verificacion/metodos/huella";
import { assertCodigoDisponible, fuenteCredencial, identificadorPorCodigo } from "../identificacion-por-codigo";
import type { EntradaServidor } from "../registro";

export const MENSAJE_HUELLA_NO_DISPONIBLE = "Ese código no se puede usar. Probá con otro.";

const fuenteHuella = fuenteCredencial("HUELLA");

export const ENTRADA_HUELLA: EntradaServidor<"HUELLA"> = {
  // Length below minimum is a failed (audited) identification, not a malformed proof.
  prueba: z.object({ metodo: z.literal("HUELLA"), huella: z.string().min(1).max(HUELLA_LONGITUD_MAXIMA) }),
  identificador: identificadorPorCodigo("HUELLA", "huella", fuenteHuella, { longitudMinima: HUELLA_LONGITUD_MINIMA }),
  rechazo: {
    NO_RECONOCIDA: "La huella no corresponde a ningún empleado habilitado.",
    AMBIGUA: "Esa huella la tiene más de un empleado. Volvé a enrolarla desde «Mi cuenta» para poder identificarte.",
  },
  rechazoGenerico: "No se pudo identificar al empleado. Volvé a pasar la huella.",
  disponible: assertHuellaDisponible,
};

export async function assertHuellaDisponible(tx: Prisma.TransactionClient, tenantId: string, usuarioId: string, huella: string): Promise<void> {
  return assertCodigoDisponible(fuenteHuella, tx, tenantId, usuarioId, huella, { mensaje: MENSAJE_HUELLA_NO_DISPONIBLE, campo: "huella" });
}
