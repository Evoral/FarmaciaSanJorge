import type { ComboboxOption } from "@/shared/ui/combobox";

export const LETRAS = ["A", "B", "C", "M"] as const;

export interface LineaEditable {
  codigo: string;
  descripcion: string;
  drogaTexto: string;
  unidadTexto: string;
  despacho: string | null;
  paisOrigen: string | null;
  matcheada: boolean;
  droga: ComboboxOption | null;
  unidadCompraId: string;
  cantidad: string;
  precioUnitario: string;
  lote: string;
  fechaVencimiento: string;
  tipoIngreso: "" | "GRAMOS" | "UI";
  potenciaDeclarada: string;
  actividadDeclarada: string;
  numeroValeAdquisicion: string;
  recordar: boolean;
  omitir: boolean;
}

let siguienteLoteManual = 0;

export function loteManual(): LineaEditable {
  siguienteLoteManual += 1;
  return {
    codigo: `manual-${siguienteLoteManual}`,
    descripcion: "",
    drogaTexto: "",
    unidadTexto: "",
    despacho: null,
    paisOrigen: null,
    matcheada: true,
    droga: null,
    unidadCompraId: "",
    cantidad: "",
    precioUnitario: "",
    lote: "",
    fechaVencimiento: "",
    tipoIngreso: "",
    potenciaDeclarada: "",
    actividadDeclarada: "",
    numeroValeAdquisicion: "",
    recordar: false,
    omitir: false,
  };
}

export function formatearMonto(valor: number): string {
  return valor.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
