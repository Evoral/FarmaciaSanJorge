/**
 * PDF/XLSX export of the libro recetario, capped at `MAX_EXPORT_ROWS` to bound memory and file size.
 * Export audit runs in a separate command after the read (two transactions are acceptable for an export log).
 */
import { z } from "zod";
import { defineQuery, defineCommand, TipoAccion } from "@/shared/usecase";
import { exportarLibroFiltro } from "../domain/filtros";
import { iterarAsientosParaExportar } from "../infrastructure/asiento-repository";
import { buildLibroPdf } from "../infrastructure/libro-pdf";
import type { AsientoListItem } from "../infrastructure/asiento-repository";
import type { ExportarLibroFiltroInput } from "../domain/filtros";

export const MAX_EXPORT_ROWS = 5000;
const EXPORT_PAGE_SIZE = 500;

export interface ExportarLibroResultado {
  items: AsientoListItem[];
  truncated: boolean;
}

export const exportarLibroQuery = defineQuery({
  name: "libro.exportar.datos",
  permiso: "libro.exportar",
  input: exportarLibroFiltro,
  handler: async ({ tx, session, input }): Promise<ExportarLibroResultado> => {
    const items: AsientoListItem[] = [];
    let truncated = false;
    for await (const page of iterarAsientosParaExportar(tx, session.tenantId, input, EXPORT_PAGE_SIZE)) {
      for (const item of page) {
        if (items.length >= MAX_EXPORT_ROWS) {
          truncated = true;
          break;
        }
        items.push(item);
      }
      if (truncated) break;
    }
    return { items, truncated };
  },
});

function resumenFiltroParaAuditoria(input: ExportarLibroFiltroInput): string {
  const partes: string[] = [];
  if (input.fechaDesde || input.fechaHasta) partes.push(`Fechas: ${input.fechaDesde ?? "…"} a ${input.fechaHasta ?? "…"}`);
  if (input.numeroDesde !== undefined || input.numeroHasta !== undefined) partes.push(`Números: ${input.numeroDesde ?? "…"} a ${input.numeroHasta ?? "…"}`);
  if (input.estado) partes.push(`Estado: ${input.estado}`);
  if (input.texto) partes.push(`Texto: "${input.texto}"`);
  return partes.length > 0 ? partes.join(" · ") : "Sin filtros";
}

const registrarExportacionLibroInput = z.object({
  formato: z.enum(["XLSX", "PDF"]),
  filtroResumen: z.string(),
  cantidadFilas: z.number().int().min(0),
  truncated: z.boolean(),
});

/** `entidadId` is the tenant itself because an export has no single affected row. */
const registrarExportacionLibroCommand = defineCommand({
  name: "libro.exportar.auditar",
  permiso: "libro.exportar",
  input: registrarExportacionLibroInput,
  audit: { entidad: "libro_recetario", accion: TipoAccion.EXPORTAR },
  handler: async ({ session, input }) => {
    return {
      output: undefined,
      audit: {
        entidadId: session.tenantId,
        motivo: `Exportación ${input.formato} del libro recetario -- ${input.cantidadFilas} fila(s)${input.truncated ? " (truncado)" : ""}. Filtros: ${input.filtroResumen}.`,
        valorNuevo: { formato: input.formato, filtroResumen: input.filtroResumen, cantidadFilas: input.cantidadFilas, truncated: input.truncated },
      },
    };
  },
});

export async function exportarLibroDatos(input: ExportarLibroFiltroInput, formato: "XLSX" | "PDF" = "XLSX"): Promise<ExportarLibroResultado & { filtroResumen: string }> {
  const resultado = await exportarLibroQuery.execute(input);
  const filtroResumen = resumenFiltroParaAuditoria(input);
  await registrarExportacionLibroCommand.execute({
    formato,
    filtroResumen,
    cantidadFilas: resultado.items.length,
    truncated: resultado.truncated,
  });
  return { ...resultado, filtroResumen };
}

export async function exportarLibroPdf(input: ExportarLibroFiltroInput, filtroResumen: string): Promise<Buffer> {
  const resultado = await exportarLibroDatos(input, "PDF");
  return buildLibroPdf(resultado.items, { filtroResumen, truncated: resultado.truncated });
}
