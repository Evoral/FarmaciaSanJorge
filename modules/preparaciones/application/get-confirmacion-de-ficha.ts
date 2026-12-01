/**
 * Read-only query for the toma workspace's pesaje dialog before any preparación exists (persists nothing).
 */
import { z } from "zod";
import { defineQuery } from "@/shared/usecase";
import { can } from "@/shared/auth/authorize";
import { NotFoundError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { unidadesDelItem } from "../domain/excipiente-por-unidad";
import { cantidadCapsulas } from "../domain/insumo";
import { getFichaParaIniciar } from "../infrastructure/preparacion-repository";
import { getBorradoresDeFicha, getExcipienteBorrador, listInsumosBorrador } from "../infrastructure/borrador-repository";
import { getFormaDeItemDeFicha, listExcipientesParaToma, listInsumosParaToma } from "../infrastructure/insumos-repository";
import { construirDatosConfirmacion, type DatosConfirmacion } from "./datos-confirmacion";

const getConfirmacionDeFichaInput = z.object({ fichaTecnicaId: uuid });

export const getConfirmacionDeFichaQuery = defineQuery({
  name: "preparaciones.confirmacionDeFicha",
  permiso: "preparaciones.iniciar",
  input: getConfirmacionDeFichaInput,
  handler: async ({ tx, session, input }): Promise<DatosConfirmacion> => {
    const ficha = await getFichaParaIniciar(tx, session.tenantId, input.fichaTecnicaId);
    if (!ficha) throw new NotFoundError("Ficha técnica no encontrada.");
    const datos = await construirDatosConfirmacion(tx, session.tenantId, ficha.id);
    const borradores = await getBorradoresDeFicha(tx, session.tenantId, ficha.id);
    const forma = await getFormaDeItemDeFicha(tx, session.tenantId, ficha.id);
    return {
      ...datos,
      puedeElaborarLote: can(session, "stock.lote.elaborar"),
      lineas: datos.lineas.map((linea) => ({ ...linea, reserva: borradores.get(linea.id) ?? null })),
      excipiente: {
        opciones: await listExcipientesParaToma(tx, session.tenantId, datos.jornadaActual),
        borrador: await getExcipienteBorrador(tx, session.tenantId, ficha.id),
        unidades: unidadesExcipiente(forma),
      },
      insumos: { opciones: await listInsumosParaToma(tx, session.tenantId, datos.jornadaActual), borrador: await listInsumosBorrador(tx, session.tenantId, ficha.id), capsulas: forma ? cantidadCapsulas(forma) : null },
    };
  },
});

function unidadesExcipiente(forma: Parameters<typeof unidadesDelItem>[0] | null): NonNullable<DatosConfirmacion["excipiente"]>["unidades"] {
  const unidades = forma ? unidadesDelItem(forma) : null;
  return unidades ? { cantidad: unidades.cantidad.toString(), dosis: unidades.dosis.toString(), singular: unidades.singular, plural: unidades.plural } : null;
}

export async function getConfirmacionDeFicha(fichaTecnicaId: string): Promise<DatosConfirmacion> {
  return getConfirmacionDeFichaQuery.execute({ fichaTecnicaId });
}
