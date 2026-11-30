/** Generic spreadsheet reader contracts for `.xlsx` and `.xls` readers. */

export interface HojaLibro {
  nombre: string;
  vacia: boolean;
}

export type CeldaCrudaBase = string | number | null;
export type CeldaCruda = string | number | Date | null;
export type FilaCruda<T = CeldaCruda> = readonly T[];

/** Maximum rows and columns a sheet reader will process before throwing. */
export const MAX_FILAS_HOJA = 50_000;
export const MAX_COLUMNAS_HOJA = 60;

export const MENSAJES_LECTURA_HOJA = {
  hojaInexistente: (nombre: string) => `La hoja «${nombre}» no existe en el archivo.`,
  hojaDemasiadoGrande: "La hoja es demasiado grande para ser procesada.",
} as const;

export interface LibroHojas<T = CeldaCruda> {
  hojas: HojaLibro[];
  /** Rows from row 1, padded with `null` to widest column; throws `ValidationError` on unknown sheet. */
  leerHoja(nombre: string): FilaCruda<T>[];
}
