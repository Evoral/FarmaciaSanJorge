export interface OpcionConMagnitud {
  id: string;
  label: string;
  tipoMagnitud: string;
  clase?: string;
  seDosificaEnUi?: boolean;
  sinonimos?: readonly string[];
  simbolo?: string;
  factorABase?: string;
}

export interface OpcionSimple {
  id: string;
  label: string;
}

export const GRID_COLS_CLASS =
  "@3xl:grid-cols-[minmax(0,2.2fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_minmax(0,1.8fr)_minmax(0,1.2fr)_40px]";
