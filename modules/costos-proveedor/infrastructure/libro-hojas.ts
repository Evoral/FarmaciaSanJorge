import type { HojaLibro } from "../domain/importacion-lista";
import type { FilaCruda } from "../domain/parsers/lista-xlsx-crystal";
import {
  MAX_COLUMNAS_HOJA,
  MAX_FILAS_HOJA,
} from "@/shared/xlsx/libro-hojas";

export { MAX_COLUMNAS_HOJA, MAX_FILAS_HOJA };

export const MENSAJES_LECTURA_HOJA = {
  hojaInexistente: (nombre: string) => `La hoja «${nombre}» no existe en el archivo.`,
  hojaDemasiadoGrande: "La hoja es demasiado grande para ser una lista de precios.",
} as const;

export interface LibroHojas {
  hojas: HojaLibro[];
  /** Rows from row 1 (index 0), padded with `null` to the widest used column. */
  leerHoja(nombre: string): FilaCruda[];
}
