/**
 * Gated on `reportes.ver` (not `recetas.crear`, so SOLO_CONSULTA can access).
 * Report filters avoid free-text paciente/médico params so GET URLs never carry patient text;
 * XLSX export audits only filter metadata and row counts, never paciente/médico text.
 */
import { z } from "zod";
import { defineQuery, defineCommand, TipoAccion } from "@/shared/usecase";
import { fechaIso } from "@/shared/validation";
import { ESTADOS_RECETA } from "../domain/receta";
import { FILTROS_PAGO_RECETA, FILTRO_PAGO_RECETA_LABELS } from "../domain/pago";
import { listRecetas } from "../infrastructure/receta-repository";
import type { RecetaListItem } from "../infrastructure/receta-repository";

export type { RecetaListItem };

export const MAX_EXPORT_ROWS = 5000;

const exportarRecetasInput = z.object({
  estado: z.enum(ESTADOS_RECETA).optional(),
  ingresoDesde: fechaIso.optional(),
  ingresoHasta: fechaIso.optional(),
  numeroInterno: z.string().trim().optional(),
  paciente: z.string().trim().max(100).optional(),
  medico: z.string().trim().max(100).optional(),
  desde: fechaIso.optional(),
  hasta: fechaIso.optional(),
  pago: z.enum(FILTROS_PAGO_RECETA).optional(),
});
type ExportarRecetasFiltro = z.infer<typeof exportarRecetasInput>;
export type ExportarRecetasFiltroInput = z.input<typeof exportarRecetasInput>;

export interface ExportarRecetasResultado {
  items: (RecetaListItem & { fechaIngreso: Date; pagada: boolean })[];
  truncated: boolean;
}

export const exportarRecetasQuery = defineQuery({
  name: "reportes.recetas.exportar.datos",
  permiso: "reportes.ver",
  input: exportarRecetasInput,
  handler: async ({ tx, session, input }): Promise<ExportarRecetasResultado> => {
    const result = await listRecetas(tx, {
      tenantId: session.tenantId,
      estado: input.estado,
      numeroInterno: input.numeroInterno,
      paciente: input.paciente,
      medico: input.medico,
      ingresoDesde: input.ingresoDesde,
      ingresoHasta: input.ingresoHasta,
      desde: input.desde,
      hasta: input.hasta,
      pago: input.pago,
      page: 1,
      pageSize: MAX_EXPORT_ROWS + 1,
    });
    const truncated = result.total > MAX_EXPORT_ROWS;
    return { items: result.items.slice(0, MAX_EXPORT_ROWS), truncated };
  },
});

function resumenFiltroParaAuditoria(input: ExportarRecetasFiltro): string {
  const partes: string[] = [];
  if (input.estado) partes.push(`Estado: ${input.estado}`);
  // The listado's search box is free text: audit only the digits the query actually matches on, never what was typed (it could be a name).
  const numero = input.numeroInterno?.replace(/\D/g, "").slice(0, 19);
  if (numero) partes.push(`Nº interno: ${numero}`);
  // Same reason: a paciente/médico search is a name or a document number; record only that it was applied.
  if (input.paciente) partes.push("Paciente: filtrado");
  if (input.medico) partes.push("Médico: filtrado");
  if (input.ingresoDesde || input.ingresoHasta) partes.push(`Fecha ingreso: ${input.ingresoDesde ?? "…"} a ${input.ingresoHasta ?? "…"}`);
  if (input.desde || input.hasta) partes.push(`Fecha prescripción: ${input.desde ?? "…"} a ${input.hasta ?? "…"}`);
  if (input.pago) partes.push(`Pago: ${FILTRO_PAGO_RECETA_LABELS[input.pago]}`);
  return partes.length > 0 ? partes.join(" · ") : "Sin filtros";
}

const registrarExportacionRecetasInput = z.object({
  filtroResumen: z.string(),
  cantidadFilas: z.number().int().min(0),
  truncated: z.boolean(),
});

const registrarExportacionRecetasCommand = defineCommand({
  name: "reportes.recetas.exportar.auditar",
  permiso: "reportes.ver",
  input: registrarExportacionRecetasInput,
  audit: { entidad: "receta_reporte", accion: TipoAccion.EXPORTAR },
  handler: async ({ session, input }) => ({
    output: undefined,
    audit: {
      entidadId: session.tenantId,
      motivo: `Exportación XLSX del reporte de recetas por estado -- ${input.cantidadFilas} fila(s)${input.truncated ? " (truncado)" : ""}. Filtros: ${input.filtroResumen}.`,
      valorNuevo: { filtroResumen: input.filtroResumen, cantidadFilas: input.cantidadFilas, truncated: input.truncated },
    },
  }),
});

export async function exportarRecetasXlsx(input: ExportarRecetasFiltroInput): Promise<ExportarRecetasResultado & { filtroResumen: string }> {
  const resultado = await exportarRecetasQuery.execute(input);
  const parsed = exportarRecetasInput.parse(input);
  const filtroResumen = resumenFiltroParaAuditoria(parsed);
  await registrarExportacionRecetasCommand.execute({
    filtroResumen,
    cantidadFilas: resultado.items.length,
    truncated: resultado.truncated,
  });
  return { ...resultado, filtroResumen };
}
