import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { DomainError, ValidationError } from "@/shared/errors";
import { listDrogasParaMatchingEnTx } from "@/modules/drogas/application/list-drogas-para-matching";
import { validarArchivoXlsx } from "@/shared/xlsx/validar-archivo-xlsx";
import { leerLibroXlsx } from "@/shared/xlsx/leer-xlsx.server";
import type { CeldaCruda } from "@/shared/xlsx/libro-hojas";
import { MENSAJE_RELEVAMIENTO_CERRADO } from "../domain/existencia-inicial";
import { detectarColumnas, esFilaVacia } from "../domain/planilla-excel";
import {
  lockTenantRelevamientoCompartido,
  relevamientoInicialAbierto,
} from "../infrastructure/existencia-inicial-repository";
import {
  createFilasRelevamiento,
  listProveedoresActivos,
  listUnidadesActivas,
  type UpsertFilaRelevamientoInput,
} from "../infrastructure/relevamiento-fila-repository";
import { leerFilaPlanilla } from "./planilla-excel-filas";

const MAX_FILAS_IMPORTACION = 1000;

export interface CeldaNoReconocida {
  fila: number;
  columna: "Droga" | "Lote" | "Vencimiento" | "Cantidad" | "Unidad" | "Potencia" | "U.I./g" | "Costo" | "Proveedor";
  valor: string;
  motivo: string;
}

export interface ImportarPlanillaExcelResultado {
  filasImportadas: number;
  noReconocidos: CeldaNoReconocida[];
}

const importarPlanillaExcelInput = z.object({
  archivo: z.unknown(),
});

export type ImportarPlanillaExcelInput = z.input<typeof importarPlanillaExcelInput>;

export const importarPlanillaExcelCommand = defineCommand({
  name: "stock.relevamiento.importar_excel",
  permiso: "stock.relevamiento.editar",
  input: importarPlanillaExcelInput,
  audit: { entidad: "relevamiento_fila", accion: TipoAccion.CREAR },
  handler: async ({ tx, session, input }) => {
    await lockTenantRelevamientoCompartido(tx, session.tenantId);
    const abierto = await relevamientoInicialAbierto(tx, session.tenantId);
    if (!abierto) {
      throw new DomainError(MENSAJE_RELEVAMIENTO_CERRADO);
    }

    const { bytes, nombreArchivo } = await validarArchivoXlsx(input.archivo);
    const libro = await leerLibroXlsx(bytes, { admitirFechas: true });

    if (libro.hojas.length === 0) {
      throw new ValidationError("El archivo no tiene hojas.");
    }

    const primeraHoja = libro.hojas[0]!;
    const filasCrudas = libro.leerHoja(primeraHoja.nombre);
    if (filasCrudas.length === 0) {
      throw new ValidationError("La hoja está vacía.");
    }

    const encabezados = filasCrudas[0]!;
    const columnas = detectarColumnas(encabezados);

    const faltantes: string[] = [];
    if (columnas.colDroga === -1) faltantes.push("Droga");
    if (columnas.colCantidad === -1) faltantes.push("Cantidad");
    if (faltantes.length > 0) {
      throw new ValidationError(
        `Falta la columna obligatoria «${faltantes.join("» y «")}» en la planilla.`,
      );
    }

    const filasDatos: { filaExcel: number; celdas: readonly CeldaCruda[] }[] = [];
    for (let i = 1; i < filasCrudas.length; i++) {
      const fila = filasCrudas[i]!;
      if (esFilaVacia(fila)) continue;
      filasDatos.push({ filaExcel: i + 1, celdas: fila });
    }

    if (filasDatos.length > MAX_FILAS_IMPORTACION) {
      throw new ValidationError(
        `El archivo supera el máximo de ${MAX_FILAS_IMPORTACION} filas permitidas (contiene ${filasDatos.length} filas con datos).`,
      );
    }

    const [drogas, unidades, proveedores] = await Promise.all([
      listDrogasParaMatchingEnTx(tx, session.tenantId),
      listUnidadesActivas(tx),
      listProveedoresActivos(tx, session.tenantId),
    ]);

    const noReconocidos: CeldaNoReconocida[] = [];
    const filasParaCrear: UpsertFilaRelevamientoInput[] = [];

    for (const { filaExcel, celdas } of filasDatos) {
      const { fila, noReconocidos: filaNoReconocidos } = leerFilaPlanilla({
        filaExcel,
        celdas,
        columnas,
        drogas,
        unidades,
        proveedores,
        tenantId: session.tenantId,
        creadoPorId: session.usuario.id,
      });
      noReconocidos.push(...filaNoReconocidos);
      if (fila) {
        filasParaCrear.push(fila);
      }
    }

    if (filasParaCrear.length > 0) {
      await createFilasRelevamiento(tx, filasParaCrear);
    }

    const resultado: ImportarPlanillaExcelResultado = {
      filasImportadas: filasParaCrear.length,
      noReconocidos,
    };

    return {
      output: resultado,
      audit: {
        entidadId: session.tenantId,
        contexto: {
          nombreArchivo,
          filasImportadas: filasParaCrear.length,
          noReconocidos: noReconocidos.length,
        },
        valorNuevo: {
          nombreArchivo,
          filasImportadas: filasParaCrear.length,
          noReconocidos: noReconocidos.length,
        },
      },
    };
  },
});

export async function importarPlanillaExcel(
  input: ImportarPlanillaExcelInput,
): Promise<ImportarPlanillaExcelResultado> {
  return importarPlanillaExcelCommand.execute(input);
}
