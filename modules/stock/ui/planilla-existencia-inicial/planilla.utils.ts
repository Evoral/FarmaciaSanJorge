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

export const DIALOG_CLASS =
  "card m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-2xl p-0 text-left text-foreground shadow-lg backdrop:bg-black/40 dark:border-zinc-800 dark:bg-zinc-900";
