import type { ComboboxOption } from "@/shared/ui/combobox";
import type { EstadoFilaLista } from "../../domain/importacion-lista";

export const numberFormat = new Intl.NumberFormat("es-AR");

export const AYUDA_ESTADO: Readonly<Record<EstadoFilaLista, string>> = {
  ASOCIADA: "Se va a cargar como costo del proveedor (nuevo o como nueva versión del vigente).",
  SIN_ASOCIAR: "No coincide con ninguna droga: elegí una o dejala afuera.",
  DUPLICADA: "La misma droga está en más de una fila: dejá solo una.",
  PRECIO_INVALIDO: "Falta el precio o no es válido: corregilo o omití la fila.",
  MAS_ANTIGUA: "El proveedor ya tiene un precio más nuevo que esta lista: no lo reemplaza.",
  SIN_CAMBIOS: "Mismo precio, unidad y fecha que el costo vigente: no se carga nada.",
  OMITIDA_PRESENTACION: "La fila es una presentación (envase): solo se importan las filas base del producto.",
  OMITIDA_UNIDAD: "La lista da el precio en una unidad de otra magnitud que la droga (por ejemplo por litro y la droga en mg): sin densidad no se puede convertir, no se carga.",
  OMITIDA: "La dejaste afuera.",
};

export interface FilaEditable {
  droga: ComboboxOption | null;
  precio: string;
  unidadPrecioId: string;
  omitida: boolean;
  recordar: boolean;
}

export type ErroresPorFila = ReadonlyMap<number, ReadonlySet<string>>;
