/**
 * The first print sets echa_impresion/impreso_por_id (frozen once set by the DB C04 trigger); every print and reprint is audited.
 */
import { z } from "zod";
import { defineQuery, defineCommand, TipoAccion } from "@/shared/usecase";
import { DomainError, NotFoundError } from "@/shared/errors";
import { uuid } from "@/shared/validation";
import { getFechaCierre, getPrimerCierreSinImprimir, marcarCierreImpreso } from "../infrastructure/cierre-repository";
import { getCierreDetalle as getCierreDetalleDb, type CierreDetalle } from "../infrastructure/cierres-queries";
import { getTenantDatosComprobante, type TenantDatosComprobante } from "../infrastructure/referencias-repository";
import { mensajeImpresionFueraDeOrden, puedeImprimirJornada } from "../domain/impresion";
import { buildCierrePdf } from "../infrastructure/cierre-pdf";

const getCierreParaImprimirInput = z.object({ id: uuid });

interface CierreParaImprimir {
  cierre: CierreDetalle;
  tenant: TenantDatosComprobante;
}

/** Own `defineQuery` (permiso `cierres.imprimir`, not `cierres.ver`) -- gates the PDF path on the SPECIFIC permiso the task assigns to printing, same "own copy per read path" discipline as `modules/libro/application/exportar-libro.ts#exportarLibroQuery` vs its list query. */
const getCierreParaImprimirQuery = defineQuery({
  name: "cierres.imprimir.detalle",
  permiso: "cierres.imprimir",
  input: getCierreParaImprimirInput,
  handler: async ({ tx, session, input }): Promise<CierreParaImprimir> => {
    const cierre = await getCierreDetalleDb(tx, session.tenantId, input.id);
    const tenant = await getTenantDatosComprobante(tx, session.tenantId);
    if (!cierre) throw new NotFoundError("El cierre no fue encontrado.");
    return { cierre, tenant };
  },
});

const marcarImpresionInput = z.object({ id: uuid });

const marcarImpresionCommand = defineCommand({
  name: "cierres.imprimir.marcar",
  permiso: "cierres.imprimir",
  input: marcarImpresionInput,
  audit: { entidad: "cierre_diario", accion: TipoAccion.IMPRIMIR_CIERRE },
  handler: async ({ tx, session, input }) => {
    // Print order: the sheets go out in date order -- a later jornada waits for every earlier one to be printed.
    const fecha = await getFechaCierre(tx, session.tenantId, input.id);
    if (!fecha) throw new NotFoundError("El cierre no fue encontrado.");
    const primerSinImprimir = await getPrimerCierreSinImprimir(tx, session.tenantId);
    if (primerSinImprimir && !puedeImprimirJornada(fecha, primerSinImprimir.fecha)) {
      throw new DomainError(mensajeImpresionFueraDeOrden(primerSinImprimir.fecha));
    }
    const primeraImpresion = await marcarCierreImpreso(tx, session.tenantId, input.id, session.usuario.id);
    return {
      output: { primeraImpresion },
      audit: {
        entidadId: input.id,
        motivo: primeraImpresion ? "Primera impresión del comprobante de cierre." : "Reimpresión del comprobante de cierre.",
        valorNuevo: { primeraImpresion },
      },
    };
  },
});

const primerCierreSinImprimirQuery = defineQuery({
  name: "cierres.imprimir.primerPendiente",
  permiso: "cierres.ver",
  input: z.object({}),
  handler: async ({ tx, session }) => getPrimerCierreSinImprimir(tx, session.tenantId),
});

export async function primerCierreSinImprimir(): Promise<{ id: string; fecha: string } | null> {
  return primerCierreSinImprimirQuery.execute({});
}

export async function imprimirCierrePdf(id: string): Promise<Buffer> {
  const { cierre, tenant } = await getCierreParaImprimirQuery.execute({ id });
  await marcarImpresionCommand.execute({ id });
  return buildCierrePdf(cierre, tenant);
}
