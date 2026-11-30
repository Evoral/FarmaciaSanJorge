/**
 * Vigencia of a ficha técnica (`openspec/specs/reserva-stock-preparacion/spec.md` R18,
 * `openspec/specs/ficha-tecnica/spec.md`). Recomputes lines instead of comparing timestamps because
 * `item_receta` has no change timestamp and edits rewrite every ítem; runs inside the caller's transaction.
 */
import type { Prisma } from "@/generated/prisma/client";
import { FichaNoGenerableError, mismasLineasPesaje } from "../domain/ficha-no-generable";
import { getItemParaFicha, getLineasUltimaFicha } from "../infrastructure/ficha-repository";
import { calcularLineasDeItemEnTx } from "./generar-ficha-tecnica";

export type EstadoFichaDeItem =
  | { vigente: true }
  | { vigente: false; motivo: "NO_ES_ULTIMA" | "DESACTUALIZADA" | "NO_VERIFICABLE"; mensaje: string };

export const MENSAJE_FICHA_DESACTUALIZADA =
  "La ficha técnica de este ítem está desactualizada: no corresponde a los datos actuales del ítem. Generá la ficha técnica de nuevo antes de reservar el stock.";

export async function evaluarFichaDeItemEnTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  itemRecetaId: string,
  fichaTecnicaId: string,
): Promise<EstadoFichaDeItem> {
  const ultima = await getLineasUltimaFicha(tx, tenantId, itemRecetaId);
  if (!ultima || ultima.id !== fichaTecnicaId) {
    return {
      vigente: false,
      motivo: "NO_ES_ULTIMA",
      mensaje: "Esta ficha técnica ya no es la última versión del ítem: recargá la página para trabajar con la ficha vigente.",
    };
  }

  const item = await getItemParaFicha(tx, tenantId, itemRecetaId);
  if (!item) return { vigente: false, motivo: "NO_VERIFICABLE", mensaje: "Ítem de receta no encontrado." };

  try {
    const lineas = await calcularLineasDeItemEnTx(tx, tenantId, item);
    return mismasLineasPesaje(lineas, ultima.lineas) ? { vigente: true } : { vigente: false, motivo: "DESACTUALIZADA", mensaje: MENSAJE_FICHA_DESACTUALIZADA };
  } catch (error) {
    if (!(error instanceof FichaNoGenerableError)) throw error;
    return {
      vigente: false,
      motivo: "NO_VERIFICABLE",
      mensaje: `La ficha técnica de este ítem no se puede verificar contra sus datos actuales: ${error.message}`,
    };
  }
}
